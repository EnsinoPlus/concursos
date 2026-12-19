// Configuração do estilo (Tailwind). Para refazer o estilo depois de mudar as classes:
//   npx tailwindcss@3.4.17 -c tailwind.config.js -i entrada.css -o estilo.css --minify
module.exports = {
  darkMode: 'class',
  content: ['./index.html', './admin.html', './app.js', './trilha.js', './auth.js', './perfil.js', './planos.js', './sync.js', './busca.js', './filtros.js', './mapa.js', './estatisticas.js', './concursos.js', './acompanhar.js', './meuedital.js', './offline.js', './admin.js'],
  theme: { extend: {
    fontFamily: { sans: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'], mono: ['"JetBrains Mono"', 'monospace'] },
    // Visual 2026-12, opção A: azul-royal (#1d3fd6) com amarelo. "indigo" vira o azul-royal em todo o site;
    // os cinzas escuros puxam para o azul-marinho no modo escuro.
    colors: {
      indigo: { 50: '#eef2ff', 100: '#dfe6ff', 200: '#c4d0ff', 300: '#9db0ff', 400: '#6f87fb', 500: '#4763f0',
                600: '#1d3fd6', 700: '#1832b0', 800: '#172c8c', 900: '#172a6e', 950: '#0f1a45' },
      slate: { 50: '#f8fafc', 100: '#e4e9f3', 200: '#c2cce0', 300: '#a3afc8', 400: '#94a0c0', 500: '#3e4a6b',
               600: '#2a3557', 700: '#26325a', 800: '#1a2447', 900: '#111a36', 950: '#0a1128' }
    }
  } },
  plugins: []
};
