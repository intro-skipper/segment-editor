export const isPopupFocused = (): boolean =>
  document.activeElement?.closest(
    '[role=dialog], [role=alertdialog], [role=menu], [role=listbox]',
  ) != null
