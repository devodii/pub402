import * as DialogPrimitive from "@radix-ui/react-dialog";
import * as SelectPrimitive from "@radix-ui/react-select";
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

export interface SelectOption {
  value: string;
  label: React.ReactNode;
}

export function Select({ value, onValueChange, options, id, disabled, placeholder }: { value: string; onValueChange: (value: string) => void; options: SelectOption[]; id?: string; disabled?: boolean; placeholder?: string }) {
  return (
    <SelectPrimitive.Root value={value} onValueChange={onValueChange} disabled={disabled}>
      <SelectPrimitive.Trigger id={id} className="select-trigger">
        <SelectPrimitive.Value placeholder={placeholder} />
        <SelectPrimitive.Icon aria-hidden>▾</SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content className="select-content" position="popper" sideOffset={6}>
          <SelectPrimitive.Viewport style={{ padding: 4 }}>
            {options.map((option) => (
              <SelectPrimitive.Item key={option.value} value={option.value} className="select-item">
                <span className="check" aria-hidden>✓</span>
                <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}

export function Dialog({ trigger, title, description, children, open, onOpenChange }: { trigger: React.ReactNode; title: string; description?: string; children: React.ReactNode; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Trigger asChild>{trigger}</DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="dialog-overlay" />
        <DialogPrimitive.Content className="dialog-content">
          <DialogPrimitive.Title>{title}</DialogPrimitive.Title>
          <DialogPrimitive.Description className="description">{description}</DialogPrimitive.Description>
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
