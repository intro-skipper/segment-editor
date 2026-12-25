/** Whether a dialog, a menu or a list of options has the focus. */
export const isPopupFocused = (): boolean =>
  document.activeElement?.closest(
    '[role=dialog], [role=alertdialog], [role=menu], [role=listbox]',
  ) != null
