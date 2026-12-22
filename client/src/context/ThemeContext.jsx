import { createContext, useContext, useEffect, useState } from 'react';

export const COLOR_THEMES = [
  { id: 'mangesh', name: 'Mangesh Olive', note: 'Company colours from the logo', swatch: ['#36371b', '#62642a', '#b5c91f'] },
  { id: 'steel', name: 'Steel Blue', note: 'Cool industrial blue with orange accent', swatch: ['#152640', '#2f548c', '#ea7a2e'] },
  { id: 'forest', name: 'Forest Green', note: 'Deep green with amber accent', swatch: ['#133f33', '#1d775c', '#e5b012'] },
  { id: 'graphite', name: 'Graphite', note: 'Neutral grey with red accent', swatch: ['#2b303c', '#515d78', '#ec4659'] },
  { id: 'copper', name: 'Copper', note: 'Warm copper with teal accent', swatch: ['#563123', '#a45831', '#14b8a6'] },
  { id: 'anjali', name: 'Anjali Pink', note: 'Girly pink with lavender, cute stickers included', swatch: ['#7e1948', '#f0438d', '#c084fc'] },
];

const ThemeContext = createContext({ theme: 'light', toggle: () => {}, colorTheme: 'mangesh', setColorTheme: () => {}, setTheme: () => {} });

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(() => localStorage.getItem('erp.theme') || 'light');
  const [colorTheme, setColorTheme] = useState(() => localStorage.getItem('erp.colorTheme') || 'mangesh');
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('erp.theme', theme);
  }, [theme]);
  useEffect(() => {
    document.documentElement.dataset.theme = colorTheme;
    localStorage.setItem('erp.colorTheme', colorTheme);
  }, [colorTheme]);
  const toggle = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
  return <ThemeContext.Provider value={{ theme, setTheme, toggle, colorTheme, setColorTheme }}>{children}</ThemeContext.Provider>;
}
export const useTheme = () => useContext(ThemeContext);
