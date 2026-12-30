# WM•OS

Site com login para organizar a vida e a casa. Cada área fica em uma aba do menu, e a página Início resume todas.

- **Financeiro** (contas e cartões, entradas e saídas, contas a pagar/receber, parcelamentos, contas mensais, transferências, etiquetas, comprovantes, cofrinho que rende CDI e avisos por e-mail)
- **Compras** (listas para marcar no mercado, compartilhadas em tempo real entre duas contas ligadas)

Como é feito:

- **Front-end:** React + Vite + TypeScript + Tailwind, site estático no GitHub Pages
- **Login e banco:** Supabase (Auth com e-mail e senha + Postgres com Row Level Security)
- **Endereço:** https://financeiro.wagnergobbi.com.br

## Primeira configuração

### 1. Supabase
1. Crie um projeto novo em https://supabase.com (região São Paulo).
2. **SQL Editor → New query**: cole o conteúdo de cada arquivo de `supabase/migrations/`, em ordem (`0001`, `0002`…), e clique em **Run**.
3. **Authentication → Users → Add user → Create new user**: seu e-mail e uma senha forte, com *Auto Confirm User* marcado.
4. **Authentication → Sign In / Providers**: desligue **Allow new users to sign up** (assim só você entra).
5. **Authentication → URL Configuration**: *Site URL* = `https://financeiro.wagnergobbi.com.br` e, em *Redirect URLs*, adicione `https://financeiro.wagnergobbi.com.br/**` (usado no "Esqueci minha senha").
6. **Project Settings → API Keys**: copie a *Project URL* e a *Publishable key* (`sb_publishable_...`).
   Nunca use a *secret key* no site.

7. **E-mails** (opcional): publique a função e diga ao banco o endereço do projeto. Rode uma vez no SQL Editor:
   ```sql
   select vault.create_secret('https://SEU-PROJETO.supabase.co', 'hub_url');
   ```
   ```bash
   npx supabase functions deploy emails --no-verify-jwt   # a função confere sozinha quem chamou
   ```
   O resto (chave do [Resend](https://resend.com), remetente, avisos e horário) se configura no hub, em **E-mails**.

8. **Gastos pelo iPhone** (opcional): publique a função `gastos`.
   ```bash
   npx supabase functions deploy gastos --no-verify-jwt   # confere a chave do atalho ou o login
   ```
   Cada pessoa cria a própria chave e vê o passo a passo em **Para conferir → Atalhos do iPhone**. É lá também que quem
   administra cola a chave da [API do Claude](https://platform.claude.com), que lê os comprovantes. Sem ela, o resto funciona.

### 2. GitHub
1. **Settings → Secrets and variables → Actions → Variables**: crie
   `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` com os valores acima.
2. **Settings → Pages → Source**: *GitHub Actions*. Em *Custom domain*: `financeiro.wagnergobbi.com.br`
   e marque *Enforce HTTPS* quando liberar.
3. Rode o workflow **Deploy no GitHub Pages** (aba Actions) ou faça um push na `main`.

### 3. DNS
No provedor do domínio, crie um registro **CNAME** `financeiro` → `waggobbi.github.io`.

## Desenvolvimento local

```bash
npm install
cp .env.example .env.local   # preencha com URL e publishable key
npm run dev
```

Para um Supabase local (precisa de Docker): `npx supabase start` aplica a migração;
use a URL e a publishable key que ele mostra.

## Segurança
- A publishable key é pública por design; quem protege os dados são as políticas RLS:
  cada tabela `fin_*` só deixa o dono (`auth.uid() = user_id`) ler e gravar.
- Uma lista de compras é só de quem criou ou, se marcada, das duas contas ligadas. Só quem criou renomeia ou apaga.
- Um gatilho impede apontar um lançamento para conta/categoria de outro usuário.
- Os comprovantes ficam num bucket privado, numa pasta por usuário; o site abre cada um com um link que vale 10 minutos.
- A chave do Resend fica cifrada no Vault do Supabase. O site grava, mas não consegue ler.
  Só quem administra o hub troca a chave e o remetente; cada pessoa tem os próprios avisos.
- O atalho do iPhone usa uma chave própria, que só envia gastos para conferir e pode ser cancelada. O banco guarda só o resumo dela.
- A chave da API do Claude também fica no Vault, com um limite de leituras por mês definido no hub.
- Cadastro aberto deve ficar desligado no Supabase.
- `npm run teste:privacidade` cria dois usuários no Supabase local e confere que um não lê, muda nem usa nada do outro.
  Roda sozinho nos pull requests que mexem no banco. Tabela nova precisa entrar nele, senão ele falha.

## Mais de um usuário
Cada pessoa tem login e dados próprios. Para incluir alguém: **Authentication → Users → Add user → Send invitation**.
O link do convite abre o hub e pede para criar a senha. O envio padrão do Supabase só entrega para a equipe do projeto;
para convidar outras pessoas, configure o Resend em **Authentication → Emails → SMTP Settings**.

O administrador é o primeiro usuário que já existia quando a migração `0008` rodou. Para definir à mão:
```sql
insert into public.hub_admins (user_id) select id from auth.users where email = 'voce@exemplo.com';
```

### Grupo e Nós
Duas pessoas ligam as contas pela tela **Nós** (convite e aceite, migração `0009`). O grupo vale para o hub todo: tabela
compartilhada tem `grupo_id` e a regra `using (grupo_id = (select public.hub_meu_grupo()))`.

As tabelas `fin_*` continuam só do dono. O módulo Nós (`0011`) guarda o que é dos dois em `nos_*`, que o site só lê; toda
gravação passa por funções do banco. Cada gasto gera um lançamento com a parte de cada pessoa e, para quem pagou, uma
transferência com o que adiantou. Rode `npm run teste:privacidade` depois de mexer em qualquer tabela.

Foto de cada pessoa (`0013`): fica em `hub_membros`, reduzida pelo site, e só o grupo vê. Nunca ponha fotos em `public/`.

Contas da casa (`0019`): `nos_contas_casa` guarda a conta que se repete, todo mês, todo ano (`intervalo` = 12) ou em `parcelas`, e
`nos_gerar` cria um gasto previsto por vencimento, até 12 meses à frente. Só entra na soma quando alguém marca como paga.

Compra compartilhada (`0015`, que substitui o cartão compartilhado da `0012`): cada um lança nos próprios cartões e marca a
compra em `nos_de_quem` (`metade`, `outro` ou vazio, que é privado). Gatilhos do banco mantêm a linha em `nos_gastos` e a
parte da outra pessoa no financeiro dela (`nos_espelho`, sem conta nem fatura). Na fatura o valor cheio é `valor_compra`, e
`valor` é só a parte de quem lançou. A `0016` apaga colunas antigas: rode só depois de publicar o site.

### Gastos pelo iPhone
A função `gastos` recebe o aviso do Apple Pay, um comprovante ou um texto e grava em `fin_recebidos` (`0014`), a lista
**Para conferir**. Nada vira lançamento sozinho: a pessoa confirma, e a tela avisa quando o gasto parece repetido.
O texto da imagem é tratado como dado, nunca como instrução para a IA.

### Contas por e-mail
Cada pessoa cria um endereço em **Para conferir → Contas por e-mail** (`0018`) e o cadastra na companhia de luz, de água etc.
O Resend recebe o e-mail e avisa a função `gastos` (webhook assinado), que guarda o PDF, extrai o texto (`unpdf`, com as senhas
que a pessoa guardou) e lê com a IA. A conta espera em **Para conferir** e, aceita, vai para **A pagar** com o código e o Pix.
Se a conta já estava prevista, `fin_recebido_prevista` acerta o valor e o vencimento dela, inclusive no Nós.

- Código de barras e Pix só são aceitos com os dígitos verificadores certos (`gastos/codigos.ts`, usado também pelo site).
- O QR code e as barras desenhadas são lidos no navegador, quando a pessoa abre a lista (`codigosDoArquivo.ts`).
- Para ligar: um domínio com recebimento no Resend (ou o `.resend.app` da conta) e uma chave “Full access”, colados nessa tela.
  A chave e o segredo do webhook ficam no Vault. O hub nunca paga nada.

### Importar fatura
Em **Cartões → Importar fatura**, a pessoa manda o PDF do banco ou prints. A mesma função `gastos` lê com a IA e grava a lista em
`fin_importacoes` (`0017`); o arquivo não é guardado. PDF com senha é aberto no navegador e vai como imagem, então a senha não sai
do aparelho. A pessoa corrige a lista, e `fin_importar_fatura` lança tudo ou nada. O que já está no cartão vem desmarcado.
Se a função mudar, publique de novo com `functions deploy gastos`: o merge publica só o site.

Compras à vista de mesmo nome (várias corridas, por exemplo) aparecem em uma linha com o total, que abre para mostrar cada uma.
É só visual (`repetidas.ts`): no banco, cada compra continua separada.

## Como adicionar um módulo
1. Crie `src/modules/<nome>/index.tsx` exportando um `HubModule` (nome, páginas, bloco da página Início e rotas).
2. Registre em `src/modules/registry.ts`.
3. Crie uma migração `supabase/migrations/000N_<nome>.sql` com prefixo próprio nas tabelas e RLS igual à do financeiro.
