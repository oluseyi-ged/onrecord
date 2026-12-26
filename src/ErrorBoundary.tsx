import { Component, type ReactNode } from 'react'

/** A broken screen still says something and offers a way back. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError() {
    return { broken: true }
  }
  render() {
    if (!this.state.broken) return this.props.children
    return (
      <main className="screen pad">
        <p>Something went wrong. Your record is safe.</p>
        <button type="button" className="btn" onClick={() => location.assign('/')}>Start again</button>
      </main>
    )
  }
}
