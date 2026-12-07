# One image for the site, the table setup and the scheduled jobs; docker-compose.yml runs each.
# ponytail: full node_modules, not Next's standalone output, because the scripts need them; ~1 GB image.
FROM node:22-slim
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && chown -R node:node .next
ENV NODE_ENV=production
USER node
EXPOSE 3000
CMD ["npx", "next", "start", "-H", "0.0.0.0"]
