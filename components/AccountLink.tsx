"use client";

// 다른 기기와 기록 합치기(/analyze#records 머리). 이 기기 익명 계정을 이메일 계정으로 이음
// 이메일 입력 → 메일(처음이면 확인 메일, 이미 있는 계정이면 로그인 메일. 화면 안내는 같은 문구) → 메일 링크를 이 브라우저에서 열면
// 같은 계정이면 바로 연결, 다른 계정이면 "N건을 이메일 계정과 합칠까요?" 확인 뒤에만 합치기
// 규칙 · 순서는 lib/session.ts 「계정 연결」 절. 클라우드 설정이 없으면 카드 숨김
// 공개 전(ACCOUNT_LINK_PUBLIC false): ?link=1 주소이거나 메일 링크로 돌아온 주소일 때만 보임

import { useEffect, useState, type FormEvent } from "react";
import { politeReason } from "@/lib/field";
import { accountState, cancelLink, confirmLink, finishLink, requestLink, type AccountState, type LinkDone } from "@/lib/session";
import { Button, Card, ErrorState } from "./ui";

// 실제 메일 왕복을 확인하기 전까지 숨김. 확인 뒤 true
const ACCOUNT_LINK_PUBLIC = false;
// 메일 링크가 돌아올 화면. Supabase Redirect URL 허용 목록에 이 주소가 있어야 함
const RETURN_PATH = "/analyze";

type Note = { tone: "ok" | "error"; text: string };
type Ask = { email: string | null; count: number };

const doneNote = (done: LinkDone): Note =>
  done.syncReason
    ? { tone: "error", text: `계정에 연결했지만 기록은 아직 맞추지 못했어요. ${politeReason(done.syncReason)} 기기 기록은 그대로 있고 다음에 다시 맞춰요.` }
    : { tone: "ok", text: `계정에 연결했어요. 이 기기 기록 ${done.merged}건을 올리고, 계정 기록 ${done.pulled}건과 맞췄어요.` };

export default function AccountLink() {
  const [shown, setShown] = useState(ACCOUNT_LINK_PUBLIC);
  const [state, setState] = useState<AccountState | null>(null);
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [note, setNote] = useState<Note | null>(null);

  useEffect(() => {
    let alive = true;
    // 메일 링크로 돌아왔으면 먼저 처리하고 주소에서 code · 오류 · 토큰을 바로 지움(공개 전에는 ?link=1을 남겨 카드가 다시 보이게)
    const finish = finishLink(window.location.href);
    const flag = new URLSearchParams(window.location.search).get("link") === "1";
    if (finish) window.history.replaceState(null, "", `${RETURN_PATH}${ACCOUNT_LINK_PUBLIC ? "" : "?link=1"}#records`);
    if (!ACCOUNT_LINK_PUBLIC && !flag && !finish) return;
    void (async () => {
      const done = finish ? await finish : null;
      const s = await accountState();
      if (!alive) return;
      setShown(true);
      setState(s);
      if (!done) return;
      if (done.ok === "ask") setAsk({ email: done.email, count: done.count });
      else if (!done.ok) setNote({ tone: "error", text: politeReason(done.reason) });
      else setNote(doneNote(done));
    })();
    return () => {
      alive = false;
    };
  }, []);

  if (!shown || !state || state.kind === "off") return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNote(null);
    const r = await requestLink(email, `${window.location.origin}${RETURN_PATH}`);
    setBusy(false);
    if (!r.ok) return setNote({ tone: "error", text: politeReason(r.reason) });
    // 처음 연결 · 이미 있는 계정 모두 같은 안내(가입 여부를 화면에 드러내지 않음)
    setSent(true);
    setNote({ tone: "ok", text: `${email.trim()} 주소로 확인 메일을 보냈어요. 메일에 있는 링크를 이 브라우저에서 열어 주세요.` });
  };

  const merge = async () => {
    setBusy(true);
    setNote(null);
    const r = await confirmLink();
    const s = await accountState();
    setBusy(false);
    setState(s);
    if (!r.ok) return setNote({ tone: "error", text: politeReason(r.reason) });
    setAsk(null);
    setNote(doneNote(r));
  };

  const skip = () => {
    cancelLink();
    setAsk(null);
    setNote({ tone: "ok", text: "합치지 않았어요. 이 기기 계정과 기록은 그대로예요." });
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
            : "기록은 기기마다 따로 저장돼요. 이메일을 연결하면 같은 이메일을 쓰는 기기끼리 기록을 합쳐요. 이 기기 기록은 지우지 않아요."}
        </p>
      </div>
      {ask && (
        <div className="card-inset flex flex-col gap-2 px-3.5 py-3" role="alertdialog" aria-labelledby="account-ask">
          <p id="account-ask" className="text-body text-ink">
            이 기기 기록 {ask.count}건을 {ask.email ?? "이메일"} 계정과 합칠까요?
          </p>
          <p className="text-sup text-ink-3">합치면 이 기기는 그 계정을 쓰고, 그 계정 기록도 이 기기로 받아요. 본인 이메일이 맞을 때만 합치세요.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="md" loading={busy} loadingLabel="합치는 중…" onClick={merge}>
              합치기
            </Button>
            <Button size="md" disabled={busy} onClick={skip}>
              합치지 않기
            </Button>
          </div>
        </div>
      )}
      {!linked && !ask && (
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
            {sent ? "메일 다시 받기" : "확인 메일 받기"}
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
