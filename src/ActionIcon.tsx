// Pixel-aligned artwork sized to stay legible at phone scale.
export function ActionIcon({ kind }: { kind: 'play' | 'discard' | 'deal' }) {
  return <svg className="action-art" viewBox="0 0 24 24" aria-hidden="true" shapeRendering="crispEdges">
    {kind === 'discard' ? <>
      <path fill="#301829" d="M3 7h18v3h-2v11h-2v2H7v-2H5V10H3zm5-4h2V1h4v2h2v2H8z"/>
      <path fill="#ffe1b1" d="M2 5h20v3H2zm5 5h10v10H7z"/>
      <path fill="#a43b34" d="M9 11h2v7H9zm4 0h2v7h-2z"/>
    </> : <>
      <path fill="#132529" d="M1 6h4V3h4V1h13v2h1v17h-2v2H8v-2H5v-1H1z"/>
      <path fill="#e9714f" d="M3 8h2v9H3z"/>
      <path fill="#53bc9f" d="M7 5h2v13H7z"/>
      <path fill="#fff5d2" d="M11 3h10v16H11z"/>
      {kind === 'deal'
        ? <path fill="#24816c" d="M13 10h1V8h1V6h2v2h1v2h1v2h-1v2h-1v2h-2v-2h-1v-2h-1z"/>
        : <path fill="#b34432" d="M15 6h2v2h2v2h1v2h-1v2h-2v2h-2v-2h-2v-2h-1v-2h1V8h2z"/>}
    </>}
  </svg>;
}
