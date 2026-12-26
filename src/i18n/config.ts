import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'

import { getEffectiveLocale, useAppStore } from '@/stores/app-store'
import enUS from './locales/en-US.json'
import de from './locales/de.json'
import fr from './locales/fr.json'

export const supportedLocales = ['en-US', 'de', 'fr'] as const
export type SupportedLocale = (typeof supportedLocales)[number]

const resources = {
  'en-US': { translation: enUS },
  de: { translation: de satisfies typeof enUS },
  fr: { translation: fr satisfies typeof enUS },
}

i18n.on('languageChanged', (language) => {
  document.documentElement.lang = language
})

void i18n.use(initReactI18next).init({
  resources,
  lng: getEffectiveLocale(useAppStore.getState().locale),
  fallbackLng: 'en-US',
  interpolation: {
    escapeValue: false, // React already escapes values
  },
  react: {
    useSuspense: false, // Disable suspense for simpler error handling
  },
})

export default i18n
