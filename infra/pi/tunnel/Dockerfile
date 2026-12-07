FROM alpine:3.22
RUN apk add --no-cache openssh-client
COPY tunnel.sh /tunnel.sh
RUN chmod +x /tunnel.sh
CMD ["/tunnel.sh"]
