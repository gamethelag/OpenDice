/** Settings most people can leave alone, folded away until wanted */
export function FineTune({ label = 'Fine-tune', children }) {
  return (
    <details className="fine-tune">
      <summary>{label}</summary>
      <div className="fine-tune-body">{children}</div>
    </details>
  )
}
