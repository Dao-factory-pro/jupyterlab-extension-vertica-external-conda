import * as React from 'react';

/** `mm:ss` ecoule depuis le montage : pour savoir qu'une requete longue est toujours vivante (F2). */
export function Elapsed(): JSX.Element {
  const [seconds, setSeconds] = React.useState(0);
  React.useEffect(() => {
    const id = window.setInterval(() => setSeconds(s => s + 1), 1000);
    return () => window.clearInterval(id);
  }, []);
  const text = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  return (
    <span className="jp-VerticaExplorer-elapsed" aria-hidden="true">
      {text}
    </span>
  );
}
