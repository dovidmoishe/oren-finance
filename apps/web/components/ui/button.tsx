import Link from "next/link";
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "./utils";

import type { ButtonShape, ButtonSize, ButtonVariant } from "./button-surface";

export type { ButtonShape, ButtonSize, ButtonVariant };

type SharedButtonProps = {
  children: ReactNode;
  className?: string;
  /** `rounded` (10px corners) is the default everywhere; `pill` is for round icon and toolbar buttons. */
  shape?: ButtonShape;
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

/**
 * Quiet, tactile buttons: a hairline ring and a small drop instead of a border, a soft
 * top-to-bottom shade with a pale top edge on filled buttons, and a small press.
 * The same surfaces are described in `button-surface.ts`, which the mobile Button renders;
 * keep the two in step.
 */
const baseClasses =
  "group relative inline-flex items-center justify-center gap-2 font-medium tracking-[-.01em] whitespace-nowrap transition-[background-color,color,box-shadow,transform,filter] duration-150 ease-[cubic-bezier(.23,1,.32,1)] active:scale-[.97] motion-reduce:active:scale-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:pointer-events-none disabled:opacity-60";

const raisedClasses =
  "bg-panel text-foreground shadow-[0_0_0_1px_rgb(23_23_23/.08),0_1px_2px_rgb(23_23_23/.12)] hover:bg-panel-subtle dark:shadow-[inset_0_1px_0_rgb(255_255_255/.05),0_0_0_.5px_var(--border-strong),0_1px_2px_rgb(0_0_0/.5)]";

const inkClasses =
  "bg-linear-to-b from-[color-mix(in_srgb,var(--primary)_86%,#fff)] to-primary text-primary-foreground shadow-[inset_0_1px_0_rgb(255_255_255/.14),0_0_0_1px_var(--primary),0_1px_2px_rgb(23_23_23/.4),0_6px_12px_-4px_rgb(23_23_23/.45)] hover:brightness-[1.12]";

const variantClasses: Record<ButtonVariant, string> = {
  white: raisedClasses,
  black: inkClasses,
  primary: inkClasses,
  secondary: raisedClasses,
  ghost: "text-muted hover:bg-panel-subtle hover:text-foreground",
  danger:
    "bg-linear-to-b from-[color-mix(in_srgb,var(--danger)_84%,#fff)] to-danger text-danger-foreground shadow-[inset_0_1px_0_rgb(255_255_255/.3),0_0_0_1px_var(--danger-hover),0_1px_2px_color-mix(in_srgb,var(--danger-hover)_45%,transparent)] hover:brightness-[1.08]",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "oren-btn-sm px-3 text-xs",
  md: "oren-btn-md px-4 text-sm",
  lg: "oren-btn-lg px-6 text-[15px]",
  /** Page calls to action and confirm buttons in sheets: 44px tall. */
  xl: "h-11 px-[18px] text-[14px]",
  icon: "oren-btn-icon",
};

/** The button's classes, for the rare anchor that must stay a plain `<a>` (full page loads into /app). */
export function buttonClassName(variant: ButtonVariant = "secondary", size: ButtonSize = "md", shape: ButtonShape = "rounded", className?: string) {
  return getButtonClasses(variant, size, shape, className);
}

function getButtonClasses(variant: ButtonVariant, size: ButtonSize, shape: ButtonShape, className?: string) {
  return cn(baseClasses, variantClasses[variant], shape === "pill" ? "rounded-full" : "rounded-[10px]", sizeClasses[size], className);
}

export function Button(props: ButtonProps) {
  if (props.href !== undefined) {
    const { children, className, href, shape = "rounded", size = "md", variant = "secondary", ...anchorProps } = props;
    return (
      <Link className={getButtonClasses(variant, size, shape, className)} href={href} {...anchorProps}>
        {children}
      </Link>
    );
  }

  const { children, className, shape = "rounded", size = "md", type = "button", variant = "secondary", ...buttonProps } = props;
  return (
    <button className={getButtonClasses(variant, size, shape, className)} type={type} {...buttonProps}>
      {children}
    </button>
  );
}

export function ButtonLink(props: ButtonLinkProps) {
  return <Button {...props} />;
}
