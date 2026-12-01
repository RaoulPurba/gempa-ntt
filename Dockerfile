FROM node:22-alpine AS dependencies
WORKDIR /app
ENV ASTRO_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

FROM dependencies AS development
COPY . .
EXPOSE 4321
CMD ["npm", "run", "dev"]

FROM development AS build
ARG SITE_PREFIX=""
ENV SITE_PREFIX=${SITE_PREFIX}
RUN npm run build \
    && mkdir -p "/out${SITE_PREFIX}" \
    && cp -a dist/. "/out${SITE_PREFIX}/"

FROM nginx:stable-alpine AS production
ARG SITE_PREFIX=""
ENV SITE_PREFIX=${SITE_PREFIX} \
    API_UPSTREAM="" \
    NGINX_ENVSUBST_FILTER="^(SITE_PREFIX|API_CONNECT_ORIGIN|API_HTTP_HOST|API_TLS_NAME)$"
RUN rm -f /etc/nginx/conf.d/default.conf /usr/share/nginx/html/index.html /usr/share/nginx/html/50x.html
COPY --chmod=0755 docker/15-prepare-env.envsh /docker-entrypoint.d/15-prepare-env.envsh
COPY nginx.conf /etc/nginx/templates/default.conf.template
COPY --from=build /out/ /usr/share/nginx/html/
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
    CMD wget -qO- http://127.0.0.1/healthz || exit 1
