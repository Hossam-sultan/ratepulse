/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./public/**/*.html', './public/**/*.js'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eefaf7',
          100: '#d5f2ea',
          600: '#0f766e',
          700: '#115e59',
          800: '#134e4a',
        },
      },
    },
  },
  plugins: [],
};
