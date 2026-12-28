// What the Linux script really prints, first when it gets a certificate and
// then on an ordinary day.
export default function ScriptDemo() {
  return (
    <figure className="script-demo">
      <figcaption>The first run</figcaption>
      <pre>
        <span>$ sudo sslgenro</span>
        {"\n"}Requesting a certificate for yourdomain.com
        {"\n"}Saved in /etc/ssl/sslgenro
      </pre>
      <figcaption>Every day after that, by itself</figcaption>
      <pre>The certificate is still good. Nothing to do.</pre>
      <figcaption>20 days before it runs out</figcaption>
      <pre>
        Requesting a certificate for yourdomain.com
        {"\n"}Saved in /etc/ssl/sslgenro
      </pre>
    </figure>
  );
}
