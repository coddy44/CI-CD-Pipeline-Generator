# ---- Сборка ----
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Адрес API зашивается в сборку. По умолчанию запросы идут на тот же домен (/api/v1),
# а nginx перенаправляет их на бэкенд.
ARG VITE_API_URL=/api/v1
ENV VITE_API_URL=$VITE_API_URL
RUN npm run build

# ---- Раздача статики ----
FROM nginx:1.27-alpine
# Файлы из /etc/nginx/templates обрабатываются при старте: ${BACKEND_URL} подставляется из окружения
ENV BACKEND_URL=http://backend:8080
COPY nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
