# Service en ligne d'AstraViewer (comptes, bibliothèque Supabase, IA fournie) : une image sans secret,
# les clés sont données par l'hébergeur au démarrage (SUPABASE_*, ANTHROPIC_API_KEY, SERVICE_*).
# Le rendu reste dans le navigateur : le serveur ne fait que stocker et appeler l'IA.

# 1. Compilation : interface (Vite) et serveur en un seul fichier (esbuild).
FROM node:24-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
# Sans les scripts d'installation : rien à télécharger pour Electron ni pour les navigateurs de test.
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY . .
# Identifiant de la compilation (bandeau « nouvelle version ») : le commit, donné par GitHub Actions.
ARG ASTRA_BUILD
ENV ASTRA_BUILD=${ASTRA_BUILD}
RUN npm run build:server

# 2. Image finale : Node, le serveur et l'interface compilée, rien d'autre (ni sources, ni node_modules).
FROM node:24-slim
ENV NODE_ENV=production PORT=8080
WORKDIR /app
COPY --from=build /src/build/server ./server
COPY --from=build /src/build/dist ./dist
# Utilisateur sans droits (fourni par l'image de Node).
USER node
EXPOSE 8080
# Node reçoit lui-même SIGTERM (forme exec) : arrêt propre, requêtes en cours menées à terme.
CMD ["node", "server/index.mjs", "--service"]
