'use client';
import { useEffect, useId, useRef, type ReactNode } from 'react';
export function Modal({ title, subtitle, onClose, children }: {
    title: string;
    subtitle?: string;
    onClose: () => void;
    children: ReactNode;
}) {
    const id = useId();
    const panel = useRef<HTMLDivElement>(null);
    const close = useRef(onClose);
    close.current = onClose;
    useEffect(() => { const previous = document.activeElement as HTMLElement | null; const overflow = document.body.style.overflow; document.body.style.overflow = 'hidden'; panel.current?.focus(); const key = (e: KeyboardEvent) => { if (e.key === 'Escape') {
        e.preventDefault();
        close.current();
        return;
    } if (e.key !== 'Tab')
        return; const items = Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled),select,textarea:not(:disabled),[tabindex="0"]') || []).filter(el => el.getClientRects().length > 0); if (!items.length) {
        e.preventDefault();
        return;
    } if (e.shiftKey && (document.activeElement === items[0] || document.activeElement === panel.current)) {
        e.preventDefault();
        items.at(-1)?.focus();
    }
    else if (!e.shiftKey && document.activeElement === items.at(-1)) {
        e.preventDefault();
        items[0].focus();
    } }; document.addEventListener('keydown', key); return () => { document.body.style.overflow = overflow; document.removeEventListener('keydown', key); previous?.focus(); }; }, []);
    return <div className="baz-mobile-modal-wrap" style={{ position: 'fixed', inset: 0, zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}><div style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,.5)' }} onClick={onClose}/><div className="baz-mobile-modal-panel" ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={id} style={{ position: 'relative', background: '#fff', borderRadius: 16, width: '100%', maxWidth: 480, maxHeight: '90dvh', display: 'flex', flexDirection: 'column', boxShadow: '0 12px 48px rgba(0,0,0,.2)' }}><div className="baz-mobile-modal-header" style={{ padding: '24px 24px 16px', borderBottom: '1px solid var(--divider)', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}><div><h2 id={id} style={{ margin: '0 0 4px', fontSize: 20, fontWeight: 700 }}>{title}</h2>{subtitle && <p style={{ margin: 0, fontSize: 14, color: 'var(--faint)' }}>{subtitle}</p>}</div><button onClick={onClose} aria-label="Close dialog" style={{ background: 'none', border: 'none', fontSize: 28, cursor: 'pointer', padding: 0, lineHeight: 1, color: 'var(--faint)' }}>×</button></div><div className="baz-mobile-modal-body" style={{ padding: 24, overflowY: 'auto' }}>{children}</div></div></div>;
}
