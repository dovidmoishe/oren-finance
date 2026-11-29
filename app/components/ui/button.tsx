import Link from "next/link";
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "./utils";

export type ButtonVariant = "white" | "black" | "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg" | "icon";

type SharedButtonProps = {
  children: ReactNode;
  className?: string;
  size?: ButtonSize;
  variant?: ButtonVariant;
};

type ButtonLinkProps = SharedButtonProps &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, keyof SharedButtonProps | "href"> & {
    href: string;
  };

type ButtonActionProps = SharedButtonProps &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, keyof SharedButtonProps> & {
    href?: undefined;
  };

export type ButtonProps = ButtonLinkProps | ButtonActionProps;

const baseClasses =
  "group relative inline-flex items-center justify-center overflow-hidden rounded-[12px] font-semibold in-[.oren-app]:font-medium in-[.oren-app]:shadow-none transition-[background-color,color,box-shadow,transform] duration-200 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:pointer-events-none disabled:opacity-60";

const variantClasses: Record<ButtonVariant, string> = {
  white: "border border-border bg-panel text-foreground shadow-sm hover:border-border-strong hover:bg-panel-subtle",
  black: "bg-primary text-primary-foreground shadow-[0_10px_24px_rgb(18_15_11/0.14)] hover:bg-primary-hover",
  primary: "bg-primary text-primary-foreground shadow-[0_10px_24px_rgb(18_15_11/0.14)] hover:bg-primary-hover",
  secondary: "border border-border bg-panel text-foreground shadow-sm hover:border-border-strong hover:bg-panel-subtle",
  ghost: "text-muted hover:bg-panel-subtle hover:text-foreground",
  danger: "bg-danger text-danger-foreground shadow-sm hover:bg-danger-hover",
};

/** In the product, main actions are black pills like the site; the rest keep a soft square corner. */
const productShape: Record<ButtonVariant, string> = {
  white: "in-[.oren-app]:rounded-lg",
  black: "in-[.oren-app]:rounded-full",
  primary: "in-[.oren-app]:rounded-full",
  secondary: "in-[.oren-app]:rounded-lg",
  ghost: "in-[.oren-app]:rounded-lg",
  danger: "in-[.oren-app]:rounded-full",
};

const sheenClasses: Record<ButtonVariant, string> = {
  white: "via-brand-tint/90",
  black: "via-white/60",
  primary: "via-white/60",
  secondary: "via-brand-tint/90",
  ghost: "via-brand-soft/80",
  danger: "via-white/55",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "oren-btn-sm px-3 text-xs",
  md: "oren-btn-md px-4 text-sm",
  lg: "oren-btn-lg px-8 text-base",
  icon: "oren-btn-icon",
};

function getButtonClasses(variant: ButtonVariant, size: ButtonSize, className?: string) {
  return cn(baseClasses, variantClasses[variant], productShape[variant], sizeClasses[size], className);
}

function getButtonContent(children: ReactNode, variant: ButtonVariant) {
  return (
    <>
      <span className="relative z-10 inline-flex items-center gap-2">{children}</span>
      <span
        aria-hidden="true"
        className={cn(
          "in-[.oren-app]:hidden absolute inset-y-0 -left-[130%] z-0 w-[86%] -skew-x-12 bg-gradient-to-r from-transparent to-transparent opacity-0 transition-[left,opacity] duration-700 ease-out group-hover:left-[138%] group-hover:opacity-100 group-focus-visible:left-[138%] group-focus-visible:opacity-100 motion-reduce:hidden",
          sheenClasses[variant],
        )}
      />
    </>
  );
}

export function Button(props: ButtonProps) {
  if (props.href !== undefined) {
    const { children, className, href, size = "md", variant = "secondary", ...anchorProps } = props;
    return (
      <Link className={getButtonClasses(variant, size, className)} href={href} {...anchorProps}>
        {getButtonContent(children, variant)}
      </Link>
    );
  }

  const { children, className, size = "md", type = "button", variant = "secondary", ...buttonProps } = props;
  return (
    <button className={getButtonClasses(variant, size, className)} type={type} {...buttonProps}>
      {getButtonContent(children, variant)}
    </button>
  );
}

export function ButtonLink(props: ButtonLinkProps) {
  return <Button {...props} />;
}
