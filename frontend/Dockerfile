# Frontend image: builds the React app and serves it with nginx.
# /api/* is proxied to the `api` service, so the browser stays same-origin
# (session cookie + CSRF flow require same-origin requests).
FROM node:18-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Never ship source maps: they publish the readable source and the build machine's file paths
ENV GENERATE_SOURCEMAP=false
RUN npm run build

FROM nginx:1.25-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY nginx.tls.conf /etc/nginx/nginx.tls.conf
COPY security-headers.conf /etc/nginx/security-headers.conf
COPY --from=build /app/build /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
