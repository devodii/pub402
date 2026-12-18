import * as React from "react";

export const cx = (...names: Array<string | false | undefined>): string => names.filter(Boolean).join(" ");

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "secondary" | "outline" | "ghost" | "destructive";
  size?: "sm" | "lg" | "icon";
  loading?: boolean;
}

export function Button({ variant, size, loading, className, children, disabled, ...props }: ButtonProps) {
  return (
    <button className={cx("button", variant, size, className)} aria-busy={loading || undefined} disabled={disabled || loading} {...props}>
      {loading && <span className="spinner" aria-hidden />}
      {children}
    </button>
  );
}

export const Input = ({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) => <input className={cx("input", className)} {...props} />;
export const Textarea = ({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea className={cx("textarea", className)} {...props} />;
export const Label = (props: React.LabelHTMLAttributes<HTMLLabelElement>) => <label className="label" {...props} />;

export const Badge = ({ tone, children }: { tone?: "success" | "warning" | "info" | "primary"; children: React.ReactNode }) => (
  <span className={cx("badge", tone)}>{children}</span>
);

export function Avatar({ src, name, size = 40 }: { src: string; name: string; size?: number }) {
  const [broken, setBroken] = React.useState(false);
  return broken ? (
    <span className="avatar" style={{ width: size, height: size, display: "grid", placeItems: "center", fontWeight: 700, fontSize: size * 0.42 }}>
      {name.slice(0, 1).toUpperCase()}
    </span>
  ) : (
    <img className="avatar" src={src} width={size} height={size} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
  );
}

export function AnimatedNumber({ value, decimals = 2 }: { value: number; decimals?: number }) {
  const [shown, setShown] = React.useState(value);
  const origin = React.useRef(value);

  React.useEffect(() => {
    const start = performance.now();
    const from = origin.current;
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / 600);
      const next = from + (value - from) * (1 - (1 - progress) ** 3);
      origin.current = next;
      setShown(next);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);

  return <>{shown.toFixed(decimals)}</>;
}
