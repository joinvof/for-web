import {
  Hct,
  SchemeContent,
  SchemeExpressive,
  SchemeFidelity,
  SchemeFruitSalad,
  SchemeMonochrome,
  SchemeNeutral,
  SchemeRainbow,
  SchemeTonalSpot,
  SchemeVibrant,
  argbFromHex,
  hexFromArgb,
} from "@material/material-color-utilities";

import { SelectedTheme, TypeTheme } from "@revolt/state/stores/Theme";

/**
 * Generate the Material variables from the given properties
 *
 * Currently only generates color keys
 */
export function createMaterialColourVariables<P extends string>(
  theme: SelectedTheme,
  prefix: P,
): addPrefixToObject<MaterialColours, P> {
  switch (theme.preset) {
    case "you":
      return Object.entries(
        generateMaterialYouScheme(
          theme.accent,
          theme.darkMode,
          theme.contrast,
          theme.variant,
        ),
      ).reduce(
        (d, [key, value]) => ({
          ...d,
          [`${prefix}${key}`]: value,
        }),
        {} as addPrefixToObject<MaterialColours, P>,
      );
    default:
      return {} as never;
  }
}

/**
 * Create R,G,B triplets for MDUI variables
 */
export function createMduiColourTriplets<P extends string>(
  theme: SelectedTheme,
  prefix: P,
): addPrefixToObject<MaterialColours, P> {
  const variables = createMaterialColourVariables(theme, prefix);

  for (const key in variables) {
    const [_, r, g, b] = /#([0-9A-F]{2})([0-9A-F]{2})([0-9A-F]{2})/i.exec(
      variables[key as keyof typeof variables] as string,
    )!;

    variables[key as keyof typeof variables] =
      `${parseInt(r, 16)}, ${parseInt(g, 16)}, ${parseInt(b, 16)}` as never;
  }

  return variables;
}

type addPrefixToObject<T, P extends string> = {
  [K in keyof T as K extends string ? `${P}${K}` : never]: T[K];
};

type _addSuffixToObject<T, S extends string> = {
  [K in keyof T as K extends string ? `${K}${S}` : never]: T[K];
};

type MaterialColours = {
  primary: string;
  "on-primary": string;
  "primary-container": string;
  "on-primary-container": string;
  secondary: string;
  "on-secondary": string;
  "secondary-container": string;
  "on-secondary-container": string;
  tertiary: string;
  "on-tertiary": string;
  "tertiary-container": string;
  "on-tertiary-container": string;
  error: string;
  "on-error": string;
  "error-container": string;
  "on-error-container": string;

  "primary-fixed": string;
  "primary-fixed-dim": string;
  "on-primary-fixed": string;
  "on-primary-fixed-variant": string;
  "secondary-fixed": string;
  "secondary-fixed-dim": string;
  "on-secondary-fixed": string;
  "on-secondary-fixed-variant": string;
  "tertiary-fixed": string;
  "tertiary-fixed-dim": string;
  "on-tertiary-fixed": string;
  "on-tertiary-fixed-variant": string;

  "surface-dim": string;
  surface: string;
  "surface-bright": string;

  "surface-container-lowest": string;
  "surface-container-low": string;
  "surface-container": string;
  "surface-container-high": string;
  "surface-container-highest": string;

  "on-surface": string;
  "on-surface-variant": string;
  outline: string;
  "outline-variant": string;

  "inverse-surface": string;
  "inverse-on-surface": string;
  "inverse-primary": string;

  scrim: string;
  shadow: string;
};

/**
 * Generate a Material You colour scheme
 * @param accent Accent colour in hex format
 * @param darkMode Dark mode
 * @param constrat Constrast level
 * @returns Material colours
 */
function generateMaterialYouScheme(
  accent: string,
  darkMode: boolean,
  contrast: number,
  variant: TypeTheme["m3Variant"],
): MaterialColours {
  const hct = Hct.fromInt(argbFromHex(accent));

  let scheme;
  switch (variant) {
    case "content":
      scheme = new SchemeContent(hct, darkMode, contrast);
      break;
    case "expressive":
      scheme = new SchemeExpressive(hct, darkMode, contrast);
      break;
    case "fidelity":
      scheme = new SchemeFidelity(hct, darkMode, contrast);
      break;
    case "fruit_salad":
      scheme = new SchemeFruitSalad(hct, darkMode, contrast);
      break;
    case "monochrome":
      scheme = new SchemeMonochrome(hct, darkMode, contrast);
      break;
    case "neutral":
      scheme = new SchemeNeutral(hct, darkMode, contrast);
      break;
    case "rainbow":
      scheme = new SchemeRainbow(hct, darkMode, contrast);
      break;
    case "vibrant":
      scheme = new SchemeVibrant(hct, darkMode, contrast);
      break;
    case "tonal_spot":
    default:
      scheme = new SchemeTonalSpot(hct, darkMode, contrast);
      break;
  }

  const colours: MaterialColours = {
    primary: hexFromArgb(scheme.primary),
    "on-primary": hexFromArgb(scheme.onPrimary),
    "primary-container": hexFromArgb(scheme.primaryContainer),
    "on-primary-container": hexFromArgb(scheme.onPrimaryContainer),
    secondary: hexFromArgb(scheme.secondary),
    "on-secondary": hexFromArgb(scheme.onSecondary),
    "secondary-container": hexFromArgb(scheme.secondaryContainer),
    "on-secondary-container": hexFromArgb(scheme.onSecondaryContainer),
    tertiary: hexFromArgb(scheme.tertiary),
    "on-tertiary": hexFromArgb(scheme.onTertiary),
    "tertiary-container": hexFromArgb(scheme.tertiaryContainer),
    "on-tertiary-container": hexFromArgb(scheme.onTertiaryContainer),
    error: hexFromArgb(scheme.error),
    "on-error": hexFromArgb(scheme.onError),
    "error-container": hexFromArgb(scheme.errorContainer),
    "on-error-container": hexFromArgb(scheme.onErrorContainer),

    "primary-fixed": hexFromArgb(scheme.primaryFixed),
    "primary-fixed-dim": hexFromArgb(scheme.primaryFixedDim),
    "on-primary-fixed": hexFromArgb(scheme.onPrimaryFixed),
    "on-primary-fixed-variant": hexFromArgb(scheme.onPrimaryFixedVariant),
    "secondary-fixed": hexFromArgb(scheme.secondaryFixed),
    "secondary-fixed-dim": hexFromArgb(scheme.onSecondaryFixed),
    "on-secondary-fixed": hexFromArgb(scheme.onSecondaryFixed),
    "on-secondary-fixed-variant": hexFromArgb(scheme.onSecondaryFixedVariant),
    "tertiary-fixed": hexFromArgb(scheme.tertiaryFixed),
    "tertiary-fixed-dim": hexFromArgb(scheme.tertiaryFixedDim),
    "on-tertiary-fixed": hexFromArgb(scheme.onTertiaryFixed),
    "on-tertiary-fixed-variant": hexFromArgb(scheme.onTertiaryFixedVariant),

    "surface-dim": hexFromArgb(scheme.surfaceDim),
    surface: hexFromArgb(scheme.surface),
    "surface-bright": hexFromArgb(scheme.surfaceBright),

    "surface-container-lowest": hexFromArgb(scheme.surfaceContainerLowest),
    "surface-container-low": hexFromArgb(scheme.surfaceContainerLow),
    "surface-container": hexFromArgb(scheme.surfaceContainer),
    "surface-container-high": hexFromArgb(scheme.surfaceContainerHigh),
    "surface-container-highest": hexFromArgb(scheme.surfaceContainerHighest),

    "on-surface": hexFromArgb(scheme.onSurface),
    "on-surface-variant": hexFromArgb(scheme.onSurfaceVariant),
    outline: hexFromArgb(scheme.outline),
    "outline-variant": hexFromArgb(scheme.outlineVariant),

    "inverse-surface": hexFromArgb(scheme.inverseSurface),
    "inverse-on-surface": hexFromArgb(scheme.inverseOnSurface),
    "inverse-primary": hexFromArgb(scheme.inversePrimary),

    scrim: hexFromArgb(scheme.scrim),
    shadow: hexFromArgb(scheme.shadow),
  };

  // VOF: always use our fixed brand palette (members pick Dark/Light and
  // Normal/High contrast in Appearance, not their own colours).
  void accent;
  const high = contrast >= 0.5;
  return {
    ...colours,
    ...(darkMode ? VOF_DARK : VOF_LIGHT),
    ...(high ? (darkMode ? VOF_DARK_HIGH : VOF_LIGHT_HIGH) : {}),
  };
}

/** High contrast on top of VOF_DARK: brighter text, stronger lines */
const VOF_DARK_HIGH: Partial<MaterialColours> = {
  primary: "#FFD24D",
  "on-primary": "#000000",
  "primary-container": "#22397A",
  "on-primary-container": "#FFFFFF",
  secondary: "#D6E0FF",
  "secondary-container": "#2A4590",
  "on-secondary-container": "#FFFFFF",
  tertiary: "#FF7A8A",
  "on-tertiary": "#000000",
  "surface-dim": "#000000",
  surface: "#030915",
  "surface-container-lowest": "#000000",
  "surface-container-low": "#030915",
  "surface-container": "#08132D",
  "surface-container-high": "#102049",
  "surface-container-highest": "#1A2F66",
  "on-surface": "#FFFFFF",
  "on-surface-variant": "#E3E8F5",
  outline: "#B6C3E6",
  "outline-variant": "#7486B8",
  error: "#FF8A80",
  "on-error": "#000000",
};

/** High contrast on top of VOF_LIGHT: near-black text, dark lines */
const VOF_LIGHT_HIGH: Partial<MaterialColours> = {
  primary: "#06122E",
  "on-primary": "#FFFFFF",
  "primary-container": "#C4CEEA",
  "on-primary-container": "#000000",
  secondary: "#26314F",
  "secondary-container": "#D3DAEE",
  "on-secondary-container": "#000000",
  tertiary: "#8A0F1F",
  "on-tertiary": "#FFFFFF",
  "surface-container-low": "#F2F4FA",
  "surface-container": "#E9EDF7",
  "surface-container-high": "#DEE3F2",
  "surface-container-highest": "#D3DAEE",
  "on-surface": "#000000",
  "on-surface-variant": "#1F2840",
  outline: "#2E3A5C",
  "outline-variant": "#6E7AA0",
  error: "#A00000",
  "on-error": "#FFFFFF",
};

/** VOF "Midnight Navy": dark navy surfaces with gold accents */
const VOF_DARK: Partial<MaterialColours> = {
  primary: "#E3B93C",
  "on-primary": "#1A1400",
  "primary-container": "#16295C",
  "on-primary-container": "#E8ECF7",
  secondary: "#B5C5FB",
  "on-secondary": "#0E214D",
  "secondary-container": "#1D3470",
  "on-secondary-container": "#DCE3F5",
  tertiary: "#E0475B",
  "on-tertiary": "#FFFFFF",
  "tertiary-container": "#5A1220",
  "on-tertiary-container": "#FFD9DE",
  "surface-dim": "#060E22",
  surface: "#0A1633",
  "surface-bright": "#1D3470",
  "surface-container-lowest": "#060E22",
  "surface-container-low": "#0A1633",
  "surface-container": "#0E1C40",
  "surface-container-high": "#16295C",
  "surface-container-highest": "#1D3470",
  "on-surface": "#E8ECF7",
  "on-surface-variant": "#9AA6C7",
  outline: "#5A6A99",
  "outline-variant": "#1F3267",
  "inverse-surface": "#E8ECF7",
  "inverse-on-surface": "#0E214D",
  "inverse-primary": "#6B5400",
};

/** VOF "Clean Light": white surfaces, navy primary, red and gold touches */
const VOF_LIGHT: Partial<MaterialColours> = {
  primary: "#0E214D",
  "on-primary": "#FFFFFF",
  "primary-container": "#DCE3F5",
  "on-primary-container": "#0E214D",
  secondary: "#5B6788",
  "on-secondary": "#FFFFFF",
  "secondary-container": "#E6EBF7",
  "on-secondary-container": "#0E214D",
  tertiary: "#B22234",
  "on-tertiary": "#FFFFFF",
  "tertiary-container": "#FFDADC",
  "on-tertiary-container": "#410009",
  "surface-dim": "#E6EBF7",
  surface: "#FFFFFF",
  "surface-bright": "#FFFFFF",
  "surface-container-lowest": "#FFFFFF",
  "surface-container-low": "#F7F8FC",
  "surface-container": "#F3F5FB",
  "surface-container-high": "#ECEFF7",
  "surface-container-highest": "#E6EBF7",
  "on-surface": "#0E1A38",
  "on-surface-variant": "#5B6788",
  outline: "#7A86A6",
  "outline-variant": "#E1E6F2",
  "inverse-surface": "#0E214D",
  "inverse-on-surface": "#F3F5FB",
  "inverse-primary": "#E3B93C",
};
