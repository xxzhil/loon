FROM node:22-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY server.js ./
ENV PORT=8080
ENV WS_PATH=/vless
EXPOSE 8080
ENTRYPOINT ["node", "server.js"]
