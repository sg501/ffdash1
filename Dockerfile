# Static dashboard + /fleaflicker-api proxy (no npm dependencies at runtime)
FROM node:22-alpine

WORKDIR /app
COPY . .

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3847

USER node
EXPOSE 3847

CMD ["node", "server.mjs"]
