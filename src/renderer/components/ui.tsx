import { zh } from '../locales/zh-CN';
import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { X, LoaderCircle } from 'lucide-react';
import '../usageHelp.css';

/** 普通操作规则按需展开；原生摘要支持键盘，风险与即时状态由调用方保持可见。 */
export function UsageHelp({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <details className={`usage-help ${className}`.trim()}><summary>{zh.common.usageHelp}</summary><div className="usage-help-content">{children}</div></details>;
}

/** 对话框限制键盘焦点并在关闭后还原，关闭回调通过引用保持最新状态。 */
export function Modal({ title, children, subdialog, onClose, onEscape, initialFocus, shouldRestoreFocus, wide = false }: { title: string; children: ReactNode; subdialog?: ReactNode; onClose: () => void; onEscape?: (event: KeyboardEvent) => void; initialFocus?: RefObject<HTMLElement | null>; shouldRestoreFocus?: () => boolean; wide?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  const escapeRef = useRef(onEscape); escapeRef.current = onEscape;
  const restoreFocusRef = useRef(shouldRestoreFocus); restoreFocusRef.current = shouldRestoreFocus;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    (initialFocus?.current ?? root.current?.querySelector<HTMLElement>('input, select, textarea, button, summary'))?.focus();
    /** 拦截 Escape 并循环 Tab 焦点，避免键盘操作穿透到对话框后方。 */
    const listener = (event: KeyboardEvent) => {
      // 子窗口只接管交互。父窗口继续保留比较草稿、展开状态和滚动位置。
      if (root.current?.inert) return;
      // 输入法组合阶段的 Escape/Tab 属于输入法；捕获层必须先跳过，避免提前关闭弹窗或移动焦点。
      if (event.isComposing || event.keyCode === 229) return;
      // 嵌套内联草稿可把Escape留给自己的键盘/输入法保护，其它对话框仍沿原关闭行为。
      if (event.key === 'Escape') { if (escapeRef.current) { escapeRef.current(event); return; } event.stopPropagation(); closeRef.current(); }
      if (event.key === 'Tab') {
        const elements = root.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]');
        if (!elements?.length) return;
        if (event.shiftKey && document.activeElement === elements[0]) { event.preventDefault(); elements[elements.length - 1].focus(); }
        else if (!event.shiftKey && document.activeElement === elements[elements.length - 1]) { event.preventDefault(); elements[0].focus(); }
      }
    };
    document.addEventListener('keydown', listener, true);
    return () => { document.removeEventListener('keydown', listener, true); if (restoreFocusRef.current?.() !== false) previous?.focus(); };
  }, []);
  return <><div className="modal-overlay" style={subdialog ? { display: 'none' } : undefined}>
    <div ref={root} inert={!!subdialog} className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}><header><h2>{title}</h2><button className="icon-button" aria-label={zh.dialogs.text001} onClick={onClose}><X size={18}/></button></header>{children}</div>
  </div>{subdialog}</>;
}
/** 统一字段标签与布局，具体输入类型由调用方决定。 */
export function Field({ label, children, full = false }: { label: string; children: ReactNode; full?: boolean }) { return <label className={`field ${full ? 'full' : ''}`}><span>{label}</span>{children}</label>; }
/** 空白状态展示可操作说明，不向用户填充虚构的数据结果。 */
export function Empty({ title, text, children }: { title: string; text?: string; children?: ReactNode }) { return <div className="empty"><strong>{title}</strong>{text && <p>{text}</p>}{children}</div>; }
/** 统一呈现进行中状态，同时保留可读的文字说明。 */
export function Spinner({ text = zh.common.loading }: { text?: string }) { return <span className="spinner"><LoaderCircle className="spin" size={15}/>{text}</span>; }
/** 错误以纯文本呈现并通知辅助技术，绝不把驱动返回内容解释为 HTML。 */
export function ErrorBox({ message }: { message?: string }) { return message ? <div className="error-box" role="alert">{message}</div> : null; }
