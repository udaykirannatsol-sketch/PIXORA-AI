/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#080511',
        panel: '#130B24',
        violet: '#8B5CF6',
        lilac: '#C084FC',
      },
    },
  },
  plugins: [],
}
