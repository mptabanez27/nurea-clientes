# Decisões de execução

- Projeto separado do NureaOS em `E:\dev\nurea-clientes`.
- Começar localmente. Hospedagem e subdomínio serão tratados depois.
- Primeiro validar UX e fluxo com dados fictícios; não simular segurança que ainda não existe.
- Documentação curta em `contexto/` e `backlog/`, com `AGENTS.md` como rota de leitura para LLMs.
- O mês em foco é um ciclo editorial independente da data exata de cada postagem. Meses novos começam vazios e não herdam o planejamento de setembro.
- A logo do cliente usa máscara circular clicável; a equipe ajusta zoom e posição numa janela de prévia antes de aplicar. O arquivo original é preservado no navegador.

- Em 28/09/2026, o rebrand visual adotou a paleta #0B1E18, #C7A56B, #E7DED2 e #F7F4EE, com assinatura SVG oficial na navegação e símbolo SVG na aba do navegador. Logos dos clientes seguem independentes.

- Em 28/09/2026, a assinatura da barra lateral foi trocada pela versão logo-principal2.svg solicitada, e o favicon pelo simbolo-principal.svg.

- Em 28/09/2026, a grade inicial passou a identificar as peças como POST 1, POST 2 etc., com numeração fixa por mês, data definida e formato numa faixa acima da arte. Novas peças recebem o próximo número; Stories não entram na contagem.

- Em 28/09/2026, a barra lateral passou a usar logopng1.svg, uma versão vetorial com transparência, evitando retângulo de fundo no arquivo. Os cards do feed destacam o número POST e ordenam a grade numericamente da esquerda para a direita.
- Em 28/09/2026, o refinamento visual trocou o preenchimento dourado de `POST N` por destaque tipográfico verde, introduziu superfícies translúcidas e blur contextual, e adicionou transições de entrada e resposta nos controles com suporte a movimento reduzido.

- Em 28/09/2026, o usuário decidiu manter a regra atual de numeração e reordenação de POST 1, POST 2 etc.; a revisão não altera essa lógica.
- Em 28/09/2026, a reordenação visual do feed no modo Equipe ficou apenas por arrastar e soltar os cards; os botões de seta e Subir/Descer foram removidos.
- A simulação em grade oferece mês selecionado ou todos os conteúdos já disponíveis ao cliente no portal, em ordem de data mais recente. O perfil Studio Rose usa `@studiorosebrighenti`. A prévia não representa publicação automática no Instagram.
- A aprovação do planejamento exige arquivo próprio; o exemplo não é documento enviável. Novos posts começavam após aprovação do planejamento; em 08/12/2026 essa trava foi removida (tela e `/api/contents`) a pedido do usuário: conteúdos podem ser cadastrados sem planejamento.
- Decisões registradas no histórico permaneciam visíveis, com correções como novos eventos. Desde 09/12/2026, a pedido do usuário, a equipe edita e apaga registros do histórico de posts de verdade (sem evento de correção), para reduzir ruído; o histórico do planejamento não mudou.

- 08/12/2026: removido o limite de 8 posts do feed por mês, a pedido do usuário; a equipe controla a quantidade (posts extras recebem o próximo número em sequência). Incluído o formato "Estático" (uma imagem, como Arte).

- 09/12/2026: o cliente ganhou o modo "Revisar posts". Um cartão no topo do feed mostra quantos posts aguardam aprovação; "Começar revisão" abre o primeiro pendente e, depois de aprovar ou pedir ajuste, abre sozinho o próximo ("Revisão · 1 de N"). No fim aparece "Tudo revisado!". Abrir um card pela grade sai desse modo.
- 09/12/2026: o detalhe do post ficou mais enxuto para o cliente: a legenda aparece uma vez só (seção Legenda), categoria e versão ficam só na visão da equipe, e no celular a barra de ações ocupa uma linha, com as setas de post anterior/próximo no topo.
- 09/12/2026: o portal adotou o material de vidro e o movimento no estilo Apple (folha com gestos no celular, molas, barra de navegação inferior em vidro, barra lateral recolhível no desktop). Detalhes em `contexto/design.md`. Biblioteca nova: `motion` (molas e gestos).

