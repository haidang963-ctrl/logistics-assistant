import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'

type Kind = 'success' | 'error' | 'info'
interface Action { label: string; onClick: () => void }
interface Toast { id: number; kind: Kind; text: string; action?: Action }

const Ctx = createContext<(text: string, kind?: Kind, action?: Action) => void>(() => {})

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const close = (id: number) => setToasts((x) => x.filter((y) => y.id !== id))
  const push = useCallback((text: string, kind: Kind = 'success', action?: Action) => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t, { id, kind, text, action }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 8000 : action ? 6000 : 4000)
  }, [])
  return (
    <Ctx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`} onClick={() => close(t.id)}>
            <span>{t.text}</span>
            {t.action && (
              <button type="button" className="toast-action" onClick={(e) => { e.stopPropagation(); close(t.id); t.action!.onClick() }}>
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  )
}

export const useToast = () => useContext(Ctx)
