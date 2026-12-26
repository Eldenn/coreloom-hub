export type Locale = 'en' | 'fr'

const en = {
  language: 'Français',
  version: (version: string) => `Version ${version}`,
  home: {
    title: 'No app installed yet',
    description: 'The catalog is not here yet. It will let you install the Coreloom apps.',
  },
  unreachable: {
    title: 'The Hub does not answer',
    description: 'Check that it is running with “coreloom hub status”, then try again.',
    retry: 'Try again',
  },
  notFound: {
    title: 'Page not found',
    description: 'This address does not lead anywhere in the Hub.',
    back: 'Back to the home page',
  },
}

export type Messages = typeof en

const fr: Messages = {
  language: 'English',
  version: (version) => `Version ${version}`,
  home: {
    title: 'Aucune application installée',
    description:
      'Le catalogue n’est pas encore là. Il vous permettra d’installer les applications Coreloom.',
  },
  unreachable: {
    title: 'Le Hub ne répond pas',
    description: 'Vérifiez qu’il tourne avec « coreloom hub status », puis réessayez.',
    retry: 'Réessayer',
  },
  notFound: {
    title: 'Page introuvable',
    description: 'Cette adresse ne mène nulle part dans le Hub.',
    back: 'Revenir à l’accueil',
  },
}

export const MESSAGES: Record<Locale, Messages> = { en, fr }
