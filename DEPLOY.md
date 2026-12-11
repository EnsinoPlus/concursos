# Publicar o Ensino Plus Concursos

A API e a página rodam num único serviço (uma imagem Docker, porta 8000). A API serve a página em `/` e a si mesma em `/api`, então não há CORS nem segundo servidor.

## Variáveis de ambiente do serviço

| Variável | Valor |
|---|---|
| `DATABASE_URL` | URL do Postgres apontando para o banco `concursos` (host interno do Easypanel) |
| `SITE_URL` | endereço público da página, sem barra no fim (ex.: `https://concursos.ensinoplus.com.br`). Usado nos links dos e-mails de confirmação e de nova senha |
| `BREVO_API_KEY` | chave da API do Brevo, para enviar os e-mails de confirmação e de nova senha. Sem ela, o link só aparece no log do servidor |
| `EMAIL_REMETENTE` | opcional; remetente verificado no Brevo (padrão `noreply@ensinoplus.com.br`) |
| `ADMIN_PRINCIPAL` | e-mail do administrador principal (sempre tem acesso e não pode ser removido). Sem esta variável não há administrador principal |
| `QAPI_KEY` | chave da conta QAPI (painel em qapi.otunac.com/dashboard). Usada só pelo servidor, na importação de questões da administração. Nunca coloque no código |
| `ADMIN_SEM_LOGIN` | opcional. Com `1`, a administração (`/admin.html`) abre **sem login** para quem souber o endereço: vê os alunos e pode editar ou apagar conteúdo. Desligado por padrão; para voltar a exigir login, apague a variável e reimplante |
| `LIMITE_POR_MINUTO` | opcional; pedidos por minuto por IP (padrão 60) |

Este repositório é público: não coloque senhas, chaves nem endereços de infraestrutura no código. O login é próprio (contas no banco `concursos`, arquivo `api/contas.py`): não depende de Supabase.

## Passos

1. **Repositório:** o código está num repositório público da organização EnsinoPlus. As credenciais ficam fora do git.
2. **Easypanel:** criar um serviço de aplicação a partir do repositório, usando o `Dockerfile` da raiz, porta 8000, com as variáveis acima.
3. **Domínio e HTTPS:** apontar o domínio para o serviço no Easypanel.
4. **Login:** ao trocar de domínio, atualizar `SITE_URL` (senão os links dos e-mails levam ao endereço antigo).
5. **Teste depois de publicar:** abrir o domínio, criar conta, confirmar pelo e-mail, entrar, pedir nova senha, responder uma questão, abrir Perfil, Planos e `/admin.html`.

## Antes de vender

- Questões revisadas por um professor (hoje todas estão como "não revisadas").
- Resposta da QAPI e importação das questões, com a atribuição "Questões fornecidas por QAPI" visível na página.
- Cobrança pelo Asaas (`api/assinaturas.py`), já pronta e desligada. Para ligar:
  1. variáveis `ASAAS_API_KEY` e `ASAAS_WEBHOOK_TOKEN` (uma senha inventada, a mesma do aviso);
  2. no Asaas, criar um webhook para `https://DOMINIO/api/asaas/aviso` com os eventos de pagamento, de assinatura e de autorização do Pix Automático (`PIX_AUTOMATIC_RECURRING_AUTHORIZATION_*`);
  3. se a conta do Asaas atende outros sistemas, eles precisam ignorar cobranças com código `concursos:`;
  4. administração > Textos da página > Acesso: marcar "Cobrar pelos planos" e ajustar o guia rápido de Planos.
- O caderno carrega todas as questões de uma vez. Com milhares de questões, isso precisa virar carga aos poucos.
- O banco usa o usuário `postgres` (administrador). O recomendado é um usuário só do banco `concursos`.
