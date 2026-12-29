# KNOCK demo server. Stellar testnet only. Secrets come from the host, never from the image.
FROM node:22-slim AS build
WORKDIR /knock
COPY package.json package-lock.json ./
RUN npm ci
COPY app app
COPY scripts scripts
RUN npm run build && npm prune --omit=dev

FROM node:22-slim
WORKDIR /knock
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 ADDRESS_HEADER=X-Forwarded-For
COPY --from=build /knock/node_modules node_modules
COPY --from=build /knock/app/dist app/dist
COPY package.json ./
COPY app/server app/server
COPY scripts/lib scripts/lib
COPY deployments deployments
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=10s --start-period=20s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "app/server/server.mjs"]
