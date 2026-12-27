// A certificate can hold 100 names, so long lists stay folded until asked for.
export default function Names({ domains, shown = 3 }) {
  if (domains.length <= shown + 1) return domains.join(", ");
  return (
    <>
      {domains.slice(0, shown).join(", ")}
      <details className="names">
        <summary>{domains.length - shown} more</summary>
        {domains.slice(shown).join(", ")}
      </details>
    </>
  );
}
