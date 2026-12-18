"""build.py 결과를 Supabase에 올립니다. 로컬에서만 실행합니다.

필요한 환경 변수 (.env.local 또는 셸):
  NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (Vercel에 넣지 않습니다)
사용: python -I pipeline/upload.py --motion hitting [--out DIR] [--dry-run]
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path

import pandas as pd

BUCKET = "trials"
ATHLETE_COLS = ["id", "level", "height_in", "mass_lbs", "best_trial_id", "trial_count"]
TRIAL_COLS = ["id", "athlete_id", "motion_type", "handedness", "result_mph", "events", "has_force", "has_energy",
              "quality_status", "file_path", "frame_count", "sample_hz"]


def records(df: pd.DataFrame, cols: list[str]) -> list[dict]:
    out = df[cols].astype(object).where(df[cols].notna(), None).to_dict("records")
    for r in out:
        if isinstance(r.get("events"), str):
            r["events"] = json.loads(r["events"])
    return out


def main(motion: str, out: Path, dry_run: bool) -> None:
    trials = pd.read_csv(out / "trials.csv", dtype={"id": str, "athlete_id": str})
    athletes = pd.read_csv(out / "athletes.csv", dtype={"id": str})
    files = sorted((out / "trials").glob("*.*"))
    print(f"{motion}: athletes {len(athletes)}, trials {len(trials)}, files {len(files)}")
    if dry_run:
        return

    from dotenv import load_dotenv
    from supabase import create_client

    load_dotenv(".env.local")
    client = create_client(os.environ["NEXT_PUBLIC_SUPABASE_URL"], os.environ["SUPABASE_SERVICE_ROLE_KEY"])

    # 같은 선수가 두 종목에 있으면 trial_count는 마지막 업로드 값이 남습니다. 표시용 값입니다.
    a = records(athletes, ATHLETE_COLS)
    for r in a:
        r["best_trial_id"] = None  # FK 순서 때문에 trials 업로드 후 다시 씁니다.
    client.table("athletes").upsert(a, on_conflict="id").execute()

    rows = records(trials, TRIAL_COLS)
    for i in range(0, len(rows), 200):
        client.table("trials").upsert(rows[i:i + 200], on_conflict="id").execute()

    best = records(athletes, ["id", "best_trial_id"])
    client.table("athletes").upsert(best, on_conflict="id").execute()

    bucket = client.storage.from_(BUCKET)
    prefix = trials["motion_type"].iloc[0]
    for n, f in enumerate(files, 1):
        ctype = "application/json" if f.suffix == ".json" else "application/octet-stream"
        put(bucket, f"{prefix}/{f.name}", f.read_bytes(), ctype)
        if n % 100 == 0:
            print(f"  uploaded {n}/{len(files)}")
    print("done")


def put(bucket, path: str, body: bytes, ctype: str) -> None:
    """supabase-py 새 API(키워드 인자)와 storage3 2.x(file_options) 모두에서 동작합니다."""
    try:
        bucket.upload(path, body, content_type=ctype, cache_control="31536000", upsert=True)
    except TypeError:
        bucket.upload(path, body, file_options={"content-type": ctype, "cache-control": "31536000", "upsert": "true"})


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--motion", choices=["hitting", "pitching"], default="hitting")
    ap.add_argument("--out", type=Path)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    main(args.motion, args.out or Path("pipeline/out") / args.motion, args.dry_run)
