// Compose classes so no two set the same property: Tailwind orders utilities in
// its stylesheet, not by their order in a class list, so `h-9 h-8` keeps h-9.
const base =
  "inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full text-[13px] font-medium whitespace-nowrap transition-colors disabled:cursor-default disabled:opacity-50";
const control = `${base} h-9 gap-2 px-4 pointer-coarse:h-11`;

export const button = `${control} bg-surface text-foreground shadow-ring hover:bg-panel`;
export const primaryButton = `${control} bg-primary text-primary-foreground hover:bg-primary-hover`;
export const dangerButton = `${control} bg-danger text-danger-foreground hover:bg-danger-hover`;
export const quietButton = `${control} text-muted hover:bg-panel hover:text-foreground`;
/** A compact text link in a card header, such as "View all". */
export const headerLink = `${base} -my-1 -mr-2 h-8 gap-1 px-2.5 text-muted hover:bg-panel hover:text-foreground pointer-coarse:h-10`;
/** A button that shows a selection, such as the date range, and can truncate it. */
export const selectButton = `${base} h-9 max-w-full gap-2 bg-surface px-3.5 text-foreground shadow-ring hover:bg-panel pointer-coarse:h-11`;
export const iconButton =
  "inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted transition-colors hover:bg-panel hover:text-foreground disabled:cursor-default disabled:opacity-50";
const fieldBase =
  "h-9 rounded-xl border border-border bg-surface text-[13px] text-foreground disabled:opacity-60 pointer-coarse:h-11";
export const field = `${fieldBase} max-w-full px-3`;
/** A date input that shrinks to its column; its intrinsic width is wide. */
export const dateField = `${fieldBase} w-full min-w-0 px-2 [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-60`;
/** A card on the page: the second and last surface level. */
export const card =
  "min-w-0 overflow-hidden rounded-2xl border border-border bg-surface";
/** Two or three cards side by side on wide screens. */
export const twoUp =
  "grid items-stretch gap-4 min-[1101px]:grid-cols-2 [&>*]:min-w-0";
export const splitWide =
  "grid items-stretch gap-4 min-[1101px]:grid-cols-3 [&>*]:min-w-0 [&>:first-child]:min-[1101px]:col-span-2";
export const tableScroll =
  "w-full overflow-x-auto [&_table]:w-full [&_table]:border-collapse [&_table]:text-left [&_table]:text-[13px] [&_th]:h-10 [&_th]:border-y [&_th]:border-border [&_th]:bg-panel/60 [&_th]:px-4 [&_th]:text-[13px] [&_th]:font-normal [&_th]:whitespace-nowrap [&_th]:text-muted [&_td]:border-b [&_td]:border-border [&_td]:px-4 [&_td]:py-3 [&_tbody_tr:last-child_td]:border-b-0 [&_tbody_tr:hover_td]:bg-panel/50";
/** A message inside a card, form or dialog. */
export const inlineNotice =
  "flex items-start gap-3 rounded-xl bg-panel px-3.5 py-3 text-[13px] leading-relaxed [&_svg]:mt-0.5 [&_svg]:shrink-0 [&_p]:text-muted";
export const panelNote =
  "mt-auto border-t border-border px-5 py-3.5 text-[13px] leading-relaxed text-muted";
/** A segmented control: one group, one pressed option. */
export const segmentGroup =
  "inline-flex max-w-full flex-wrap gap-0.5 rounded-full bg-panel p-0.5";
export const segment = (active: boolean) =>
  `h-8 cursor-pointer rounded-full px-3 text-[13px] font-medium whitespace-nowrap transition-colors pointer-coarse:h-10 ${active ? "bg-surface text-foreground shadow-ring" : "text-muted hover:text-foreground"}`;
