"use client";

// 다른 기기와 기록 합치기(/analyze#records 머리). 이 기기 익명 계정을 이메일 계정으로 이음
// 이메일 입력 → 확인 메일(처음) 또는 로그인 메일(이미 있는 계정) → 메일 링크를 이 브라우저에서 열면 연결 · 합치기
// 규칙 · 순서는 lib/session.ts 「계정 연결」 절. 클라우드 설정이 없으면 카드 숨김

import { useEffect, useState, type FormEvent } from "react";
import { politeReason } from "@/lib/field";
import { accountState, finishLink, requestLink, type AccountState } from "@/lib/session";
import { Button, Card, ErrorState } from "./ui";

// 메일 링크가 돌아올 화면. Supabase Redirect URL 허용 목록에 이 주소가 있어야 함
const RETURN_PATH = "/analyze";

type Note = { tone: "ok" | "error"; text: string };

export default function AccountLink() {
  const [state, setState] = useState<AccountState | null>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);

  useEffect(() => {
    let alive = true;
    // 메일 링크로 돌아왔으면 먼저 로그인 · 합치기, 그다음 상태 읽기. 주소의 토큰은 바로 지움
    const finish = finishLink(window.location.hash);
    if (finish) window.history.replaceState(null, "", `${RETURN_PATH}#records`);
    void (async () => {
      const done = finish ? await finish : null;
      const s = await accountState();
      if (!alive) return;
      setState(s);
      if (!done) return;
      if (!done.ok) setNote({ tone: "error", text: politeReason(done.reason) });
      else if (done.syncReason)
        setNote({ tone: "error", text: `계정에 연결했지만 기록 맞추기는 끝내지 못했어요 · ${politeReason(done.syncReason)} 기기 기록은 그대로 있고 다음에 다시 맞춰요.` });
      else setNote({ tone: "ok", text: `계정에 연결했어요. 이 기기 기록 ${done.merged}개를 올리고, 계정 기록 ${done.pulled}개를 맞췄어요.` });
    })();
    return () => {
      alive = false;
    };
  }, []);

  if (!state || state.kind === "off") return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNote(null);
    const r = await requestLink(email, `${window.location.origin}${RETURN_PATH}`);
    setBusy(false);
    if (!r.ok) return setNote({ tone: "error", text: politeReason(r.reason) });
    setNote({
      tone: "ok",
      text:
        r.sent === "confirm"
          ? `${email.trim()}로 확인 메일을 보냈어요. 메일의 링크를 이 브라우저에서 열면 연결이 끝나요.`
          : `${email.trim()}로 로그인 메일을 보냈어요. 이미 그 이메일로 연결한 계정이 있어요. 메일의 링크를 이 브라우저에서 열면 이 기기 기록을 그 계정 기록과 합쳐요.`,
    });
    setState(await accountState());
  };

  const linked = state.kind === "linked";
  return (
    <Card as="section" pad="p" className="flex flex-col gap-3" aria-labelledby="account-title">
      <div>
        <h2 id="account-title" className="text-h4 text-ink">
          다른 기기와 기록 합치기
        </h2>
        <p className="mt-1 text-sup text-ink-3">
          {linked
            ? `${state.email ?? "이메일"} 계정에 연결돼 있어요. 다른 기기에서 같은 이메일로 연결하면 그 기기 기록도 이 계정에 합쳐져요.`
            : "기록은 기기마다 따로 저장돼요. 이메일을 연결하면 같은 이메일로 연결한 기기끼리 기록을 합쳐요. 이 기기 기록은 지우지 않아요."}
        </p>
      </div>
      {state.kind === "anon" && state.pendingEmail && (
        <p className="text-sup text-ink-2" role="status">
          {state.pendingEmail} 확인 대기 중이에요. 메일의 링크를 이 브라우저에서 열어 주세요. 메일이 없으면 다시 받을 수 있어요.
        </p>
      )}
      {!linked && (
        <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
          <label htmlFor="account-email" className="sr-only">
            이메일
          </label>
          <input
            id="account-email"
            type="email"
            autoComplete="email"
            required
            maxLength={254}
            className="input h-9 min-w-0 flex-1 basis-[220px]"
            placeholder="이메일 주소"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Button type="submit" size="md" loading={busy} loadingLabel="보내는 중…" disabled={!email.trim()}>
            {state.kind === "anon" && state.pendingEmail ? "메일 다시 받기" : "확인 메일 받기"}
          </Button>
        </form>
      )}
      {state.kind === "error" && <ErrorState title={politeReason(state.reason)} />}
      {note &&
        (note.tone === "error" ? (
          <ErrorState title={note.text} />
        ) : (
          <p role="status" className="text-sup text-ink-2">
            {note.text}
          </p>
        ))}
    </Card>
  );
}
