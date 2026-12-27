// Lets a long address break after the @ instead of mid-word.
export default function Email({ value }) {
  const at = value.lastIndexOf("@") + 1;
  return (
    <>
      {value.slice(0, at)}
      <wbr />
      {value.slice(at)}
    </>
  );
}
