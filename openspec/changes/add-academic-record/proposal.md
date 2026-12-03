# Change: Histórico acadêmico do GURI na Grade e nas Horas

## Why

O aluno não sabe quanto falta para se formar nem quais cadeiras obrigatórias reprovou. Hoje o faculdoug tem três problemas:

- A Grade (`/app/grade`) é um desenho fixo. Ela não mostra quais cadeiras foram concluídas, quais estão em curso e quais foram reprovadas.
- A tela Horas só mostra os grupos da página de aproveitamento (`/pta/aproveitamento`). Ela não diz quanto o curso exige de ACG, CCCG, ACEE, TCC e estágio, nem quanto já foi vencido.
- O parser de `/pta/aproveitamento` grava um grupo falso. Na página real, a tabela de solicitações fica aninhada numa linha (`tr.content-row`) da tabela de grupos, e o parser lê essa linha como grupo. O card "Horas complementares" do Início mostra esse grupo como "0 h", com o texto da tabela inteira.

Em 02/12/2026 fiz uma sondagem só de leitura na conta real. Ela mostrou que o GURI já tem esses dados em dois relatórios da página Relatórios:

- **Integralização:** cada componente do currículo separado por seção (CCCGs, obrigatórios, estágio, TCC, Unipampa Cidadã), com situação ("Vencido", "Não Vencido", "Matrícula"), período cursado e período ideal. Traz também o quadro "Estrutura Curricular" com carga exigida e vencida de ACG, ACEE, CCCG, obrigatórios, TCC, estágio e ACEV.
- **Histórico Escolar:** cada tentativa com período, situação ("Aprovado com nota", "Reprovado com nota", "Reprovado por Frequência", "Matrícula", "Aprovado sem nota"), créditos, carga horária e média.

As regras do curso (mínimo de 36 h de ACG nos grupos I, II e IV, grupo III não obrigatório, como pedir) vêm do PPC de Engenharia de Software de 2023/2025, normas de ACG, arts. 5, 9 e 12.

## What Changes

Uma etapa, **R1**:

- **Sync:** a sincronização do GURI passa a gerar e ler os relatórios Integralização e Histórico Escolar, e guarda componentes, tentativas e totais num retrato local (migration M9).
- **API:** nova rota `GET /api/academic`, com componentes, situação derivada (`concluida`, `cursando`, `reprovada`, `nao_cursada`), tentativas e totais.
- **Grade:**
  - as cadeiras obrigatórias ganham a situação real. Reprovada fica vermelha; concluída fica na cor normal com marca de concluída; em curso fica na cor normal com a marca "Cursando", inclusive quando é refeita depois de uma reprovação;
  - clicar na cadeira mostra, no inspetor, a situação e cada tentativa (período, situação e média).
- **Horas:**
  - novo quadro "Pra se formar", com exigido, vencido e faltante de cada bloco (ACG, ACEE, CCCG, obrigatórias, TCC, estágio e a ACEV dentro das obrigatórias);
  - nova lista "Cadeiras complementares (CCCG)", com as CCCGs em curso e as já cursadas, o semestre do curso em que cada uma foi feita, a situação e a média;
  - quadro "ACG por grupo", com os mínimos do PPC;
  - bloco "Como pedir ACG".
- **Correção:** o parser de `/pta/aproveitamento` ignora linhas que contêm tabela aninhada. O fixture do mock passa a seguir o layout real.

## Non-Goals

- **CCCGs futuras:** CCCGs que o aluno ainda vai cursar não aparecem. O GURI só lista a CCCG depois da matrícula.
- **CCCG na Grade:** as caixas "CCCGs" da Grade continuam como estão. As CCCGs ficam na tela Horas.
- **Docentes e tipo de CH:** nomes de docentes e tipo de carga horária do Histórico não são guardados nem exibidos.
- **Outros cursos:** a Grade continua só a de Engenharia de Software, e o mapeamento de código para cadeira é fixo.
- **Solicitar ACG pelo app:** pedir ACG, editar ou excluir solicitação, ou enviar comprovante.
- **Card do Início:** o card "Horas complementares" do Início não muda além de perder o grupo falso.
- **Nomes dos grupos de ACG:** a conta real ainda não tem solicitação de ACG, então o nome exato que o GURI dá a esses grupos é desconhecido. O vínculo com os grupos I a IV é por palavra-chave, e um grupo que não casar fica em "Outros grupos".
- **Android.**

## Evidence And Scope

| Evidência | Status | Implicação |
|---|---|---|
| `POST pta/relatorios/geraRelatorio` com `hdnRelatorio=5` e `chkIntegral[]=1,2,3` devolve `{"ocorrencia":"Redirecionando","redirect":".../pta/relatorios/visualizaRelatorio/5/<matrícula>/123"}`; o GET do redirect devolve HTML ISO-8859-1 | verificado em 02/12/2026 | o relatório é gerado sem mudar dado no GURI |
| Integralização: `table#data_table2` com linhas de seção `td[colspan=7]` e linhas de 7 colunas; dois `table#data_table_estrutura` com rótulo, exigida e vencida | verificado | parser por seletor fixo |
| Histórico (`hdnRelatorio=4`): tabelas aninhadas mal fechadas; pares de linha "Código / Atividade / Situação" e "Período / Créditos / C.H. / Média/Conceito" | verificado | parser por varredura sequencial de `tr` |
| Página de aproveitamento: `table#data_table_grupos` com `tr.content-row` contendo a tabela de solicitações | verificado | causa do grupo falso |
| Totais reais: ACG 360/0, ACEE 60/60, CCCG 480/60, obrigatórios 1920/1440, TCC 240/0, estágio 240/0, ACEV 300/195 | verificado | coerentes com o PPC (3300 h) |
| Nome dos grupos de ACG no aproveitamento | desconhecido | vínculo por palavra-chave e fallback |

## Impact

- **Specs:** nova capability `academic-record`. Os requisitos "Curriculum Grid" e "Hours Screen" de `build-faculdoug-app/academic-dashboard` ganham o comportamento descrito aqui (ADDED nesta change, sem MODIFIED, porque `build-faculdoug-app` ainda não foi arquivada).
- **Código:**
  - `packages/core`: parsers, migration M9, repositório, sync e query;
  - `packages/mock-unipampa`: rotas de relatório e fixtures fictícios;
  - `apps/server`: rota `/api/academic`;
  - `apps/web`: Grade e Horas.
- **Dependência:** nenhuma nova.
- **Ordem:** depende do merge de G2–G4, porque a M8 está naquela branch.
