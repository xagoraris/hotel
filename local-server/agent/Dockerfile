FROM node:20-alpine
RUN apk add --no-cache git postgresql17-client tzdata
ENV TZ=Europe/Athens NODE_ENV=production
WORKDIR /srv
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY src ./src
CMD ["node", "src/index.js"]
