import { TERMS_TEXT } from '@faculdoug/core';

/** Texto normativo dos termos de uso (design §19 da change add-multi-user-sessions), parágrafo por parágrafo. */
export function TermsText() {
  return (
    <>
      {TERMS_TEXT.map((p, i) => (
        <p key={i} className="text-[14px] leading-relaxed">
          {p.title !== null ? <strong>{p.title} </strong> : null}
          {p.body}
        </p>
      ))}
    </>
  );
}
