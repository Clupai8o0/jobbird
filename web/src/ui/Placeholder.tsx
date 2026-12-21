// A sheet a screen agent hasn't built yet: the title and where in the mockup to port it from.
export function Placeholder({ title, port }: { title: string; port: string }) {
  return (
    <div className="learned" tabIndex={0}>
      <div className="inner">
        <h2 className="jt">{title}</h2>
        <p>Placeholder. Port from docs/ui-directions/a7-field-guide.html {port}.</p>
      </div>
    </div>
  );
}
