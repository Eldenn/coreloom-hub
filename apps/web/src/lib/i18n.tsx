'use client'

// Coreloom UI — i18n, cut down to the texts this app's components read (the whole file is 67 kB
// gzipped). Same API as upstream: when a new component needs a group, copy it from there.
import * as React from 'react'

const en = {
  common: {
    close: 'Close',
    cancel: 'Cancel',
    loading: 'Loading',
    noResults: 'No results.',
    menu: 'Menu',
    openMenu: 'Open menu',
  },
  inputs: {
    showPassword: 'Show password',
    clearSearch: 'Clear search',
    copy: 'Copy',
    copied: 'Copied',
  },
  terminal: {
    label: 'Terminal',
    output: 'Output',
    input: 'Command',
    answer: 'Answer',
    running: 'Command running',
    stop: 'Stop (Ctrl+C)',
    clear: 'Clear',
    copy: 'Copy the output',
    copied: 'Copied',
  },
  logViewer: {
    label: 'Log',
    search: 'Search the log',
    levels: 'Levels shown',
    levelFilters: { error: 'Errors', warn: 'Warnings', info: 'Info', debug: 'Debug' },
    levelNames: { error: 'Error', warn: 'Warning', info: 'Info', debug: 'Debug' },
    tags: { error: 'ERR', warn: 'WRN', info: 'INF', debug: 'DBG' },
    wrap: 'Wrap lines',
    follow: 'Follow the end',
    copy: 'Copy the log',
    copyShown: 'Copy the lines shown',
    copied: 'Copied',
    empty: 'No lines yet.',
    noMatch: 'No line matches.',
    shown: (n: number, total: number) =>
      `${n.toLocaleString('en')} of ${total.toLocaleString('en')} lines shown`,
  },
}

type Messages = typeof en
type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends (...args: never[]) => unknown
    ? T[K]
    : T[K] extends object
      ? DeepPartial<T[K]>
      : T[K]
}

const fr: Messages = {
  common: {
    close: 'Fermer',
    cancel: 'Annuler',
    loading: 'Chargement',
    noResults: 'Aucun résultat.',
    menu: 'Menu',
    openMenu: 'Ouvrir le menu',
  },
  inputs: {
    showPassword: 'Afficher le mot de passe',
    clearSearch: 'Effacer la recherche',
    copy: 'Copier',
    copied: 'Copié',
  },
  terminal: {
    label: 'Terminal',
    output: 'Sortie',
    input: 'Commande',
    answer: 'Réponse',
    running: 'Commande en cours',
    stop: 'Arrêter (Ctrl+C)',
    clear: 'Effacer',
    copy: 'Copier la sortie',
    copied: 'Copié',
  },
  logViewer: {
    label: 'Journal',
    search: 'Rechercher dans le journal',
    levels: 'Niveaux affichés',
    levelFilters: { error: 'Erreurs', warn: 'Avertissements', info: 'Infos', debug: 'Débogage' },
    levelNames: { error: 'Erreur', warn: 'Avertissement', info: 'Info', debug: 'Débogage' },
    tags: { error: 'ERR', warn: 'AVT', info: 'INF', debug: 'DBG' },
    wrap: 'Retour à la ligne',
    follow: 'Suivre la fin',
    copy: 'Copier le journal',
    copyShown: 'Copier les lignes affichées',
    copied: 'Copié',
    empty: 'Aucune ligne pour l’instant.',
    noMatch: 'Aucune ligne ne correspond.',
    shown: (n, total) =>
      `${n.toLocaleString('fr')} ${n > 1 ? 'lignes affichées' : 'ligne affichée'} sur ${total.toLocaleString('fr')}`,
  },
}

const builtIn: Record<string, Messages> = { en, fr }

function merge<T>(base: T, over: DeepPartial<T> | undefined): T {
  if (!over) return base
  const out = { ...base } as Record<string, unknown>
  for (const [k, v] of Object.entries(over)) {
    const b = (base as Record<string, unknown>)[k]
    out[k] =
      v && typeof v === 'object' && !React.isValidElement(v) && b && typeof b === 'object'
        ? merge(b, v)
        : v
  }
  return out as T
}

/** A date-fns locale (`import { fr } from "date-fns/locale"`), passed to Calendar and DatePicker. */
type DateLocale = { code?: string } & object

interface CoreloomI18n {
  locale: string
  messages: Messages
  dateLocale?: DateLocale
  /** Formats a number for the locale (row counts, pages). */
  formatNumber: (n: number) => string
}

const fallback: CoreloomI18n = {
  locale: 'en',
  messages: en,
  formatNumber: (n) => new Intl.NumberFormat('en').format(n),
}
const I18nContext = React.createContext<CoreloomI18n>(fallback)

function CoreloomI18nProvider({
  locale = 'en',
  messages,
  dateLocale,
  children,
}: {
  /** BCP 47 tag: "fr", "fr-CA", "en-GB"… Picks the built-in messages by language (en or fr). */
  locale?: string
  /** A full dictionary for another language, or overrides for single strings. */
  messages?: DeepPartial<Messages>
  dateLocale?: DateLocale
  children: React.ReactNode
}) {
  const value = React.useMemo<CoreloomI18n>(() => {
    const base = builtIn[locale.toLowerCase().split('-')[0]] ?? en
    const nf = new Intl.NumberFormat(locale)
    return {
      locale,
      messages: merge(base, messages),
      dateLocale,
      formatNumber: (n) => nf.format(n),
    }
  }, [locale, messages, dateLocale])
  return <I18nContext value={value}>{children}</I18nContext>
}

/** The current messages, locale and date-fns locale. English when there's no provider. */
function useCoreloomI18n() {
  return React.use(I18nContext)
}

export {
  CoreloomI18nProvider,
  type DateLocale,
  type DeepPartial,
  en,
  fr,
  type Messages,
  useCoreloomI18n,
}
