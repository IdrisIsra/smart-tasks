export interface Palette {
  background: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  text: string;
  textMuted: string;
  primary: string;
  onPrimary: string;
  danger: string;
  success: string;
  warning: string;
}

export const light: Palette = {
  background: '#F6F7F9',
  surface: '#FFFFFF',
  surfaceAlt: '#EEF0F4',
  border: '#DDE1E8',
  text: '#14171C',
  textMuted: '#5E6673',
  primary: '#3F63E0',
  onPrimary: '#FFFFFF',
  danger: '#D43B3B',
  success: '#1F9D63',
  warning: '#C98400',
};

export const dark: Palette = {
  background: '#0E1116',
  surface: '#171B22',
  surfaceAlt: '#20262F',
  border: '#2C333E',
  text: '#ECEFF4',
  textMuted: '#9AA3B2',
  primary: '#7B9BFF',
  onPrimary: '#0E1116',
  danger: '#FF6B6B',
  success: '#4CD08F',
  warning: '#F2B84B',
};
