FROM node:20-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY index.js x402.js valuation.js publishedValuation.js interpretation.js statements.js meter.js copy.js telemetry.js toolFacts.js symbols.js covered-stocks.json screenCache.js ./

EXPOSE 3013

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3013/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "index.js", "--remote"]
