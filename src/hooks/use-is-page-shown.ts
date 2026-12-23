import { useEffect, useState } from 'react'

/**
 * False while Jellyfin shows a page other than the plugin's. The app keeps
 * running then, so that unsaved edits survive.
 */
export function useIsPageShown(): boolean {
  const [isShown, setIsShown] = useState(true)

  useEffect(() => {
    // Jellyfin sends this from every page it shows. The hide event of the page
    // left behind is no substitute: Jellyfin may have taken that page out of
    // the document already, and then the event does not reach it.
    const onViewShow = ({ target }: Event) => {
      const app = document.getElementById('segment-editor-root')
      setIsShown(target instanceof Node && target.contains(app))
    }
    document.addEventListener('viewshow', onViewShow)
    return () => document.removeEventListener('viewshow', onViewShow)
  }, [])

  return isShown
}
