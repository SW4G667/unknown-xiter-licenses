# Externa HS · Painel de licenças

Painel Next.js isolado da Externa HS para emissão, ativação, renovação e revogação de licenças. Interface em pt-BR; PostgreSQL é a fonte persistente. Não há deploy, credencial padrão, banco embarcado ou gravação em filesystem efêmero.

## Requisitos e configuração

- Node.js 20.9+ e PostgreSQL 14+ com TLS em produção.
- Crie um banco PostgreSQL persistente e aplique o esquema: `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/schema.sql`. Se já aplicou uma versão anterior deste esquema, execute-o novamente para criar `api_rate_limits`; os comandos são idempotentes e preservam linhas existentes.
- Copie `.env.example` para `.env.local` localmente. Não inclua o arquivo real no Git, Vercel ou artefatos públicos.
- Gere um segredo de sessão: `openssl rand -base64 48`. Configure como `SESSION_SECRET` (mínimo 32 bytes).
- Defina `ADMIN_EMAIL` e `APP_ORIGIN` (origem HTTPS exata, sem `/` final). Em produção, configure-os no provedor; não dependa de variáveis locais.
- Gere o hash de senha sem pôr a senha na linha de comando/histórico:

```sh
read -rsp 'Senha administrativa: ' ADMIN_PW; echo
ADMIN_PASSWORD_HASH="$(printf %s "$ADMIN_PW" | node scripts/hash-password.mjs)"
unset ADMIN_PW
printf 'Configure ADMIN_PASSWORD_HASH=%s no ambiente seguro do deploy.\n' "$ADMIN_PASSWORD_HASH"
unset ADMIN_PASSWORD_HASH
```

A senha deve ter pelo menos 14 caracteres. O hash usa scrypt (N=32768, r=8, p=1). Gere e armazene o valor em um gerenciador de segredos; não o adicione ao repositório. Defina `DATABASE_URL` para a URL do provedor. As conexões exigem TLS `verify-full` e SCRAM channel binding `require`; os parâmetros de URL que tentem substituir essa política são rejeitados. Os testes de integração também exigem PostgreSQL local com TLS e autenticação SCRAM.

```sh
npm install
npm run dev
# verificações antes de publicar
npm run typecheck
npm run build
npm start
```

Em Vercel, crie um projeto a partir deste diretório, escolha Next.js, configure as variáveis acima e use um banco PostgreSQL externo persistente. Aplique o SQL do esquema uma vez antes de receber tráfego. Este trabalho não publica nem provisiona recursos.

## Segurança e dados

- Admin autenticado por e-mail e scrypt. O cálculo scrypt ocorre **fora de transações e sem conexão PostgreSQL emprestada**. Sessões HMAC `HttpOnly`, `SameSite=Strict`, `Secure` em produção, validade de oito horas e `session_id` mantido no PostgreSQL; logout apaga a linha, e cada autorização consulta se ela ainda existe. Reaplique o esquema: cookies antigos, criados antes da tabela `admin_sessions`, deixam de autenticar. Se o PostgreSQL falhar no logout, a API responde `503` e não finge ter revogado a sessão.
- Login tem limite PostgreSQL compartilhado entre instâncias de **20 tentativas por 5 min por conta administrativa configurada**, independentemente do IP informado, e limite adicional de 8/5 min por IP confiável. Todas as instâncias devem usar o mesmo PostgreSQL e o mesmo `SESSION_SECRET`; sem esse segredo idêntico, os buckets divergem e sessões assinadas entre instâncias não funcionam. A cota por conta é consumida por credenciais válidas ou inválidas; quem atingir a cota bloqueia todos os demais até o fim da janela, então habilite um WAF/Vercel Firewall para proteger `/api/admin/login` e considere MFA/IdP antes de uso exposto. A validação pública limita 60/min por IP; a API administrativa de licenças, 120/min por IP. Limites são janelas fixas, compartilhadas via PostgreSQL; falha de banco/limitador bloqueia com `503`. Não são proteção volumétrica contra DoS.
- Em produção, o código só aceita IP quando `VERCEL=1` e `x-real-ip` e `x-vercel-forwarded-for` são IPs sintaticamente válidos e iguais; nos endpoints limitados, IP ausente resulta em `503`, em vez de cair silenciosamente em bucket `unknown`. Em desenvolvimento, `x-real-ip` é somente conveniência local. **Isso pressupõe tráfego chegando pela borda Vercel diretamente.** Na configuração do Vercel, use domínio/DNS apontado para Vercel e não encaminhe cabeçalhos do cliente por proxy próprio; se houver CDN/proxy à frente, restrinja a origem e configure-o para remover/sobrescrever cabeçalhos somente depois de validar o cliente. Não declare essa cadeia confiável sem teste no deploy real; no ambiente local não foi possível confirmar quais headers a Vercel efetivamente entrega. A Vercel documenta `x-real-ip`/`x-vercel-forwarded-for` como IP do cliente e que `x-forwarded-for` pode variar quando há proxy adicional: https://vercel.com/docs/headers/request-headers .
- `APP_ORIGIN` é obrigatório em produção e deve ser a origem HTTPS canônica exata. Mutations, login e logout exigem `Origin` exato (e recusam `Sec-Fetch-Site` cross-site). HSTS é emitido em build de produção com `max-age=31536000`, sem `includeSubDomains` nem `preload`; confirme HTTPS no domínio Vercel e no custom domain, e que a configuração gerada está presente nas respostas implantadas.
- `api_rate_limits` guarda buckets HMAC por identificador e acumula uma linha por chave observada; limpe linhas antigas periodicamente, por exemplo `DELETE FROM api_rate_limits WHERE updated_at < now()-interval '2 days';`. Limpe sessões expiradas por exemplo com `DELETE FROM admin_sessions WHERE expires_at < now()-interval '1 day';`. O pool local limita uma instância a uma conexão em produção; use URL poolada, pois isso não limita o total de instâncias.
- Chaves são aleatórias com 192 bits; o painel mostra o segredo completo somente na emissão. PostgreSQL guarda SHA-256 da chave, não a chave recuperável. É possível emitir de 1 a 50 chaves por solicitação, com duração inteira de 1 a 3650 dias ou 1 a 87600 horas; a criação do lote ocorre em transação única e é integralmente revertida se uma inserção falhar. A validade começa na emissão (`now()` no banco), não na primeira ativação; isso preserva a semântica existente. O endpoint mantém `key` e `id` no retorno de emissão (compatibilidade de uma chave) e também inclui `keys` com todos os itens. `deviceId` é um identificador aleatório por instalação gerado pelo app; a primeira validação vincula a chave a ele. A renovação soma dias à maior entre validade atual e agora. Revogação não é revertível nem pode ser renovada pela interface.
- O serviço grava IP de ativação e IP da última validação somente se `clientIp()` aceitar o cabeçalho de borda como confiável (produção Vercel: `x-real-ip` e `x-vercel-forwarded-for` iguais e válidos; fora da Vercel em produção, rejeita ambos). `x-forwarded-for` é ignorado. Os IPs ficam no PostgreSQL, mas não são devolvidos pela API de validação nem exibidos no painel. Confirme a cadeia real de proxy no deploy antes de atribuir valor de segurança a esse IP. Não envie IMEI, número de série ou identificador de hardware.
- A aplicação não implementa expurgo automático de IPs. Antes do uso real, defina retenção compatível com sua finalidade/obrigações e agende no provedor uma limpeza, por exemplo: `UPDATE licenses SET activation_ip=NULL,last_seen_ip=NULL WHERE last_seen_at < now()-interval '30 days';`. O intervalo de exemplo é decisão operacional, não garantia jurídica. Restrinja acesso, backups e logs do PostgreSQL.
- Falha da base resulta em erro fechado (`503`), sem licença local/temporária. A validação de dispositivo é baseada no identificador que o cliente envia: não equivale a atestação de integridade do Android; um cliente modificado pode contornar a própria checagem. Para decisões de alto risco, adicione atestação e revisão de ameaça.

## Contrato Android

`POST /api/license/validate` com JSON e TLS:

```json
{"key":"ULP-<chave emitida>","deviceId":"install-<id aleatório persistido pelo app>"}
```

Resposta válida (`200`): `{"valid":true,"licenseId":"<UUID de licenses.id>","expiresAt":"2027-02-01T12:00:00.000Z","message":"Licença válida até ..."}`. `licenseId` só é retornado após chave, validade e vínculo de instalação serem aceitos; respostas inválidas não o incluem. O ID também fica visível e pesquisável no painel autenticado. Ele não é uma credencial: conhecer o UUID não autoriza renovar ou revogar; essas operações continuam exigindo sessão administrativa válida. Nem `device_id` nem IP são devolvidos pela validação ou exibidos no painel. A mensagem está em português e usa `America/Bahia`. Chave inválida, expirada, revogada ou vinculada a outra instalação retorna `403` com `valid:false` e uma mensagem. JSON incorreto retorna `400`; indisponibilidade do banco `503`. Não armazene a chave em logs. Use um identificador aleatório criado pelo próprio app; não use ID de hardware. Revalide periodicamente no servidor e respeite a validade da resposta; não confie somente em relógio local.

## Limites conhecidos

Sem infraestrutura provisionada, não foi possível validar conexão real com PostgreSQL, credenciais de produção, proxy/IP, integração do Android, migrações em ambiente gerenciado, proteção de tráfego ou deploy. Este diretório contém um starter autocontido para painel/API, não uma auditoria de segurança nem uma validação de conformidade.
