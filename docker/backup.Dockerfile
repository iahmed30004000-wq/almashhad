# حاوية النسخ الليلي: بس pg_dump/pg_restore وسكربتات scripts/*.sh. نفس إصدار PostgreSQL تبع القاعدة (16).
FROM postgres:16-alpine
COPY scripts/backup.sh scripts/restore.sh scripts/backup-loop.sh /app/
RUN mkdir /backups && chown postgres:postgres /backups && chmod 700 /backups
USER postgres
ENV BACKUP_DIR=/backups
HEALTHCHECK --interval=1h --timeout=10s --start-period=2m --retries=1 \
  CMD ["sh", "-c", "[ -n \"$(find /backups -maxdepth 1 -name 'mashhad-*.dump' -mmin -2160 | head -n1)\" ]"]
CMD ["sh", "/app/backup-loop.sh"]
