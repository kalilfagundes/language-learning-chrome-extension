<p align="center"><img src="media/hero-pt.jpg" alt="A extensão num filme com legenda em alemão: legenda dupla, cartão de consulta da palavra, barra de ferramentas e idiomas suportados" width="100%"></p>

# Extensão do Chrome para aprender idiomas com Netflix, YouTube, Stremio e mais

Aprenda idiomas com os filmes, séries e vídeos que você já assiste: no Stremio, no YouTube, na Netflix e em outros sites.

> English: see [README.md](README.md).

São duas peças independentes:

| Peça | Onde funciona | Precisa de servidor? |
|---|---|---|
| **Extensão do Chrome/Edge** (`extension/`, a principal) | Player do Stremio Web (web.stremio.com e app.strem.io), YouTube e qualquer site | Não |
| **Addon do Stremio** (`src/`, opcional) | Apps nativos do Stremio (PC, TV, celular): faixas de legenda do addon | Sim (`npm start`) |

## Extensão do Chrome/Edge

### Instalar

Requer Node.js 22+ só para montar a pasta; não há dependências.

```powershell
npm run build:extension
```

1. Abra `chrome://extensions` (ou `edge://extensions`) e ative o **Modo do desenvolvedor**.
2. Clique em **Carregar sem compactação** e escolha a pasta `dist/extension`.
3. Clique no ícone da extensão e escolha o idioma que está aprendendo e o idioma da tradução.
4. Assista em **web.stremio.com** (ou app.strem.io/shell-v4.4), com o app do Stremio aberto no PC, porque ele fornece o servidor de streaming. Desligue a legenda do próprio Stremio.

Depois de mudar o código, rode `npm run build:extension` de novo e clique em ↻ na extensão.

### No player do Stremio

- **Legenda bilíngue** sobre o vídeo: original e tradução, linha a linha ou em frases inteiras.
- **Passe o mouse numa palavra**: tradução, fonética, definições (Wiktionary), links para dicionários (Cambridge, Reverso, YouGlish, Google), pronúncia, salvar e explicação por IA no contexto.
- **Gramática no card da palavra**, para qualquer língua que o Wiktionary cobre: forma de dicionário ("ging" → *gehen*, "Häuser" → *Haus*, clicável) e, nos substantivos, gênero, artigo e plural (*das Haus · pl. Häuser*, *la maison*, *el/la*, *il/lo/la*, *o/a*, *de/het*, *en/ett*). Essa nota vai junto quando você salva a palavra e aparece no flashcard e no Anki.
- **Verbos separáveis** (alemão e holandês): em "Wann fängt der Film an?", o card de *fängt* (ou de *an*) mostra **fängt … an → anfangen (começar)**, com botão para salvar o verbo inteiro. A combinação é conferida no Wiktionary, então só aparece quando o verbo existe (*anrufen*, *aufstehen*, *opbellen*…).
- **Toda palavra e frase salva leva tradução**, mesmo se você assiste só com a legenda no idioma que está aprendendo.
- **Áudio original**: a palavra ou frase salva guarda o trecho falado do filme, e o flashcard toca esse áudio. As streams do Stremio vêm de outra origem, e a página não pode ler o som delas. Por isso, na primeira vez em cada aba, abra o popup da extensão e clique em **Record**, ou aperte `Alt+Shift+A`. A partir daí a extensão grava o som da aba (só na memória, últimos 60 s) e recorta a linha quando você salva. Se você salvar com a linha ainda tocando, ou pausada no meio (passando o mouse numa palavra), o áudio é anexado sozinho assim que ela termina de tocar. Quando não dá para salvar o áudio, o aviso diz o motivo.
- **Selecione uma frase** para traduzir e salvar.
- **Cores pelo que você já sabe** (estados da palavra e i+1):
  - cada palavra é *nova*, *aprendendo* (tem flashcard com intervalo abaixo de 21 dias), *conhecida* (flashcard com 21 dias ou mais, ou marcada) ou *ignorada* (nomes, interjeições);
  - os estados vêm dos seus próprios flashcards, não do Anki;
  - uma **palavra nova sublinhada em vermelho** é comum o bastante para valer aprender agora (i+1). As conhecidas ficam sem cor, as ignoradas ficam apagadas, e as raras e os nomes não são marcados, para a tela não ficar toda vermelha;
  - o card da palavra tem os botões **Known** e **Ignore** (um segundo clique desfaz);
  - o chip na barra mostra quanto do episódio você entende (**72% known · 18 to learn**). Clicar nele abre as palavras do episódio, com as recomendadas primeiro e sem as que você já sabe;
  - no popup, em **Words**, você diz quantas das palavras mais comuns já sabe (por exemplo, as 2.000 primeiras) e até onde vão as sugestões. Isso vale por idioma e é salvo na hora;
  - a frequência vem das legendas do OpenSubtitles ([FrequencyWords](https://github.com/hermitdave/FrequencyWords), CC BY-SA 4.0), baixada uma vez por idioma. Japonês, coreano e tailandês não têm lista: neles as cores vêm só das suas marcas e flashcards.
- Linha anterior, repetir e próxima, **loop da linha**, pausa ao passar o mouse.
- **Preparar o episódio**: logo no começo, a extensão calcula as poucas palavras (até 8) que você ainda não domina e que mais aparecem no episódio, e oferece aprender antes do play (*8 words … are said 68 times in this episode*). Para cada uma, a palavra, quantas vezes é dita e uma linha em que aparece; `Enter` mostra o significado e depois salva para revisão, `K` marca como conhecida, `→` pula. Nomes (palavras nunca escritas em minúscula no episódio) ficam de fora.
- **Não peguei** (botão de orelha na barra, ou `Alt+M`): repete a linha a 0,75× e anota as palavras que você já conhece lendo mas não reconheceu ouvindo. Elas ganham um sublinhado pontilhado azul na legenda e, no Learning Center, viram cartões de escuta até você acertá-las de ouvido.
- Legendas antigas em inglês feitas por OCR ("l was", "lf", "l'm") são corrigidas para "I was", "If", "I'm" antes de tudo.
- **Legenda pelo que você sabe**, a partir dos estados das palavras:
  - **Só linhas com palavra nova** (engrenagem → *Show lines* → *New words only*, ou `Alt+N`): as linhas em que você já conhece tudo somem, e a legenda só aparece quando há algo para aprender. Nomes e palavras ignoradas não contam como novas;
  - **Pausa automática** (`Alt+P`) alterna entre desligada, **depois de toda linha** e **só nas linhas i+1**, as que têm exatamente uma palavra nova. Na pausa i+1, a palavra nova fica destacada e a tradução fica borrada por 3 segundos (ou até um clique nela): **adivinhe antes de ver**. Tentar lembrar antes da resposta fixa mais do que só ler;
  - os dois precisam das cores das palavras ligadas (popup → **Words**). Sem elas, todas as linhas aparecem.
- **Quiz do episódio** (botão **?** na barra, ou `Alt+Q`): até 8 perguntas de múltipla escolha com as palavras do episódio, primeiro as que você salvou assistindo, depois as que ainda está aprendendo e as i+1:
  - **significado** (a palavra e a linha em que foi dita → a tradução), **lacuna** (a linha com a palavra escondida → qual palavra falta) e **escuta** (a palavra é falada → como se escreve);
  - as opções erradas vêm de outras palavras do mesmo episódio. Responda com `1`–`4`, `Enter` avança, `Esc` fecha;
  - no fim, o placar e as palavras que você errou, com a estrela para salvar cada uma;
  - quando passa a última fala do episódio, a extensão oferece o quiz uma vez.
- **Velocidade**, **tamanho e posição** da legenda, **ajuste de sincronia**.
- **Destaque palavra por palavra** acompanhando a fala.
- **Expressões sublinhadas** (phrasal verbs e idioms em inglês): o card da palavra mostra também a expressão inteira.
- **Linha de pronúncia** para japonês, chinês e coreano (romaji, pinyin, romanização).
- Tradução visível, borrada, oculta ou **teste de escuta** (original escondido, tradução como dica).
- **Painel lateral**:
  - **Transcrição** clicável (modo leitura);
  - **Palavras do episódio**, as palavras que vale estudar, sem as muito comuns nem nomes, com tradução e botão de salvar;
  - **IA**, com resumo do episódio e explicações de gramática.
- **Shadowing**: você repete a linha em voz alta e recebe uma nota palavra por palavra. Em navegadores sem o serviço de voz do Google (Brave, alguns Chromium), ele tenta o reconhecimento local do Chrome e, se não houver, grava sua voz para você comparar com o original.
- **Ditado**: a legenda fica escondida, o vídeo pausa no fim de cada linha, você digita o que ouviu e recebe a correção.
- **Salvar a linha** (estrela) nas suas frases e **Assistir depois** (volta ao ponto exato).
- Aba **IA**: perguntas sobre o episódio, resumo, gramática e **AI Talk** sobre o que você assistiu.
- **Exportar a legenda bilíngue** em SRT.

Atalhos padrão (Alt + tecla, para não brigar com os do Stremio). Todos podem ser trocados no Learning Center → **Settings**, junto com as teclas da revisão (Espaço e 1–4) e as demais configurações:

| Tecla | Ação |
|---|---|
| `A` / `D` | linha anterior / próxima |
| `S` | repetir a linha |
| `L` | loop da linha |
| `P` | pausa automática: desligada · toda linha · linhas i+1 |
| `N` | só linhas com palavra nova |
| `H` | pausa ao passar o mouse |
| `T` | tradução visível, borrada ou oculta |
| `V` (segurar) | mostra a tradução borrada ou oculta (ou o original, no teste de escuta) enquanto a tecla estiver apertada |
| `B` | painel lateral |
| `W` | destaque palavra por palavra |
| `K` | salvar a linha |
| `R` | shadowing |
| `X` | ditado |
| `G` | gramática da linha (IA) |
| `Q` | quiz do episódio |
| `[` / `]` | velocidade |
| `=` / `-` | tamanho da legenda |
| `↑` / `↓` | posição da legenda |
| `,` / `.` | sincronia |
| `C` | mostrar ou ocultar a legenda de estudo |

### Nota de pronúncia de verdade (OpenPronounce, opcional)

Por padrão, o shadowing dá nota comparando as palavras que o reconhecimento de voz do navegador entendeu, o que é tolerante com a pronúncia. Para uma avaliação por **fonema**, com nota geral, precisão, fluência e prosódia, cada palavra colorida e o som esperado contra o som que você fez, use o [OpenPronounce](https://github.com/OpenPronounce/OpenPronounce) rodando no seu computador:

```powershell
pip install torch --index-url https://download.pytorch.org/whl/cpu
pip install "openpronounce[app]"
winget install eSpeak-NG.eSpeak-NG
python tools/pronounce_server.py
```

O `tools/pronounce_server.py` é um servidor nosso, pequeno, que usa a biblioteca do OpenPronounce sem a etapa de "distância acústica". Assim ele **nunca baixa o modelo inglês** (`wav2vec2-large-960h`), que o servidor oficial baixa mesmo para alemão. Por padrão ele carrega só o modelo de fonemas, que é multilíngue (~1,2 GB), e já dá nota geral, precisão, fluência, prosódia e erros por palavra e por som. Com `--with-transcription` ele carrega também o modelo de transcrição do idioma (para alemão, `jonatasgrosman/wav2vec2-large-xlsr-53-german`, ~1,2 GB) e mostra o texto que ouviu. Os modelos baixam na primeira análise.

Precisa do `ffmpeg` (as gravações do navegador são WebM) e, para idiomas além do inglês, do `espeak-ng`. O servidor encontra o `espeak-ng` sozinho na pasta padrão do instalador do Windows.

No popup da extensão, em **Pronunciation scoring**, escolha **OpenPronounce**, confirme o endereço (`http://localhost:8000`) e clique em **Test connection**.

- Idiomas: inglês, francês, espanhol, alemão, italiano, português e holandês. Só o inglês foi validado com avaliadores humanos. Para alemão, a nota vem de um avaliador genérico ajustado para o alemão. Idiomas fora dessa lista continuam usando o navegador.
- Se o servidor não responder, o shadowing volta para o reconhecimento do navegador e avisa.
- Licença: o OpenPronounce é AGPL-3.0. A extensão só conversa com o servidor que você roda, não inclui o código dele.

### No YouTube

Abra um vídeo em youtube.com: o mesmo overlay do Stremio aparece no player, com as mesmas funções e atalhos.

- As legendas de estudo são as **faixas de legenda do próprio vídeo** no idioma que você aprende: as escritas primeiro, depois as geradas automaticamente. Escolha a faixa no seletor do overlay.
- Se o vídeo não tem legenda nesse idioma, a extensão oferece a **tradução automática do YouTube** de outra faixa. O YouTube limita essa tradução e às vezes a recusa (HTTP 429), inclusive no player dele.
- As legendas do YouTube ficam escondidas enquanto as de estudo aparecem.
- Durante anúncios o overlay some e não mexe no vídeo (loop, pausa automática).
- O YouTube só entrega legendas com um token que o player gera. Por isso, se você ainda não ligou as legendas do vídeo, a extensão liga por um instante para pegar o token e depois deixa tudo como estava, inclusive a preferência de idioma que o YouTube guarda. Quando o player já baixou a faixa, a extensão reaproveita o que ele baixou.
- O áudio original das frases salvas sai direto do vídeo, sem precisar gravar a aba. A gravação da aba pelo popup (ou `Alt+Shift+A`) também funciona no YouTube.
- O ajudante de páginas (botão, seleção, página bilíngue) continua valendo no resto da página do YouTube, mas não mexe no overlay.
- Shorts não são suportados.

### Netflix, Disney+, Prime Video, Max, Coursera, Udemy, TED, Vimeo, edX, DeepLearning.AI, bilibili e ZDF

O mesmo overlay aparece no player desses sites, com as faixas de legenda do próprio site no idioma que você aprende: primeiro as legendas completas, depois as de surdos (CC) e por último as que só traduzem trechos (forced).

| Site | De onde vêm as legendas |
|---|---|
| Netflix | o manifesto do player, pedindo o formato WebVTT |
| Disney+ | as faixas da playlist HLS (segmentos WebVTT, sem vinhetas) |
| Prime Video | a resposta de `GetVodPlaybackResources` (TTML) |
| Max | o manifesto DASH (segmentos por período) |
| Udemy, bilibili, Vimeo | a lista de legendas que o player baixa |
| TED | os arquivos `full.vtt` de cada idioma do player |
| edX | a URL de transcrição do bloco de vídeo |
| ZDF | o PTMD que o player baixa (`api.zdf.de/tmd/.../ptmd/...`), escolhendo o do vídeo que toca, porque o player já baixa o do próximo |
| Coursera, DeepLearning.AI e outros players HTML5 | as faixas `<track>` do vídeo ou as que o player carregou |

- A extensão lê o que o player já baixa, com a sessão do próprio site. Nada sai da página além do texto da legenda, que vai para a extensão.
- As legendas do site ficam escondidas enquanto as de estudo aparecem.
- Na Netflix, pular de linha usa o player da Netflix, que trava se um script mexe no tempo do vídeo direto.
- Nos sites com DRM (Netflix, Disney+, Prime Video, Max) a página não consegue ler o som do vídeo. Para as frases salvas terem o áudio original, grave a aba pelo popup ou com `Alt+Shift+A`.
- Abra o vídeo depois de instalar ou atualizar a extensão: a leitura das faixas começa quando a página carrega.

### Em qualquer site

- Selecione um texto e clique no botão da extensão que aparece (ou `Alt+D`) para ver tradução, definição, pronúncia e salvar.
- `Alt+T` traduz só o parágrafo debaixo do mouse.
- Suas palavras salvas aparecem destacadas nas páginas; clique numa para ver a tradução.
- `Alt+E` ou o **botão flutuante** deixa a página bilíngue (parágrafos que já estão no seu idioma são pulados). De novo remove.

### Learning Center e Leitor

- **Learning Center**:
  - flashcards com repetição espaçada **FSRS-6**, igual à implementação de referência `py-fsrs` (mesmos parâmetros padrão, retenção de 90%, passos de aprendizado de 1 e 10 minutos e de reaprendizado de 10 minutos). Os testes usam os valores esperados dos próprios testes do `py-fsrs`;
  - caderno de vocabulário com busca, seleção e exclusão em lote;
  - frases salvas e lista "Assistir depois";
  - adicionar palavra manualmente;
  - ▶ áudio original nas listas e no verso do flashcard;
  - modos de revisão: **Words** (palavra → significado), **Listening** (você ouve a linha do filme e tenta entender antes de ver o texto), **Fill the gap** (a frase com a palavra apagada e a tradução como dica), **Say it** (você vê o significado e a frase com lacuna e diz a palavra em voz alta; o reconhecimento de fala do navegador confere) e **Mixed** (sorteia entre Words, Listening e Fill the gap). O agendamento FSRS é um só por palavra, qualquer que seja o modo;
  - **contextos que se revezam**: quando uma palavra salva aparece de novo em outro episódio ou filme, essa linha é guardada (até 6). A cada revisão o cartão mostra uma linha diferente, com a origem (*Heard again in …*), para você reconhecer a palavra fora da cena em que a salvou;
  - palavras marcadas em **Não peguei** aparecem como cartão de escuta, com o aviso de quantas vezes você não as pegou, até uma resposta Good ou Easy;
  - **frases salvas também entram na revisão**, na mesma fila das palavras e com agendamento FSRS próprio: você lê (ou só ouve, no modo Listening) e lembra a tradução. No Fill the gap, a frase vira lacuna quando contém uma palavra do seu vocabulário;
  - **Backup** e **Restore**: um arquivo `.json` com tudo (palavras com histórico de revisão, frases, assistir depois, configurações e áudios). As chaves de API ficam de fora. Restaurar mescla com o que já existe: a cópia revisada por último ganha, e nada é apagado;
  - importar CSV (Anki ou planilha) e exportar CSV;
  - **Send to Anki**: manda palavras e frases para o Anki pelo add-on AnkiConnect (código `2055492159`, com o Anki aberto). Os cards levam a tradução, a frase de contexto, a nota de gramática e o áudio original. Cada nota gera até três cards: reconhecimento, escuta (só com áudio) e lacuna (só com frase). O deck padrão é `Stremio::<idioma>`, e dá para mudar no popup. Cards que já estão no deck não são duplicados.
- **Leitor bilíngue**: abre EPUB, DOCX, MOBI/AZW3 (sem DRM), TXT, SRT, VTT ou HTML. Tem tradução por capítulo, hover nas palavras, seleção de frases, salvar e explicação por IA.
- **AI Talk**: conversa falada com a IA em cenas (café, aeroporto, entrevista…) ou sobre o episódio que você viu, com correção das suas frases e tradução das respostas.
- **Aparência**: tema claro, escuro ou automático e 5 cores de destaque.

### Tradução e IA

- **Google** (padrão, grátis, sem chave). Uma legenda inteira vai em cerca de 12 requisições, uma frase por linha.
- **DeepL** com sua chave: legendas e também traduções rápidas.
- **Claude** com sua chave da Anthropic:
  - traduções de legenda que levam o contexto em conta;
  - explicação de palavra;
  - gramática da linha;
  - resumo do episódio.

  O modelo padrão é o Claude Opus 5.5, com fallback do servidor ligado para pedidos recusados; dá para trocar por Sonnet 5.5 ou Haiku 5.5 nas configurações.

As chaves ficam no navegador e só são enviadas para a DeepL ou a Anthropic. Se o motor escolhido falhar, as legendas são traduzidas pelo Google.

## Addon do Stremio (opcional, para os apps nativos)

```powershell
npm start
```

1. Abra `http://127.0.0.1:7000/configure`, escolha os idiomas e clique em **Generate install link**.
2. Clique em **Copy addon URL**. No Stremio, vá em **Addons**, cole a URL na busca e clique em **Install**.
3. No player, escolha uma faixa:

| Faixa | O que mostra |
|---|---|
| Bilingual | Cada linha com a tradução embaixo |
| Bilingual · whole sentences | Frases quebradas juntadas e traduzidas inteiras |
| Saved words | Só o original, com as palavras salvas do addon destacadas e a tradução ao lado |

O addon também oferece um stream "Learn" que abre um Learning Player no navegador (ele precisa de um addon de stream com links HTTP diretos) e uma página `/learn.html` com flashcards.

> O vocabulário do addon fica no servidor, e o da extensão fica no navegador; são cadernos separados.
> Para usar o addon na TV ou no celular, publique-o num servidor com HTTPS (`HOST=0.0.0.0`, `PORT`), porque o Stremio só aceita `http://` para `127.0.0.1`.

## Limitações

- **Legendas por IA (Whisper):** não há. A API do Claude não transcreve áudio; as legendas vêm do site ou do OpenSubtitles.
- **Tradutor de PDF:** não há, porque precisaria embutir o pdf.js na extensão.
- **Hover no player dos apps nativos do Stremio:** o Stremio não permite. Use o Stremio Web com a extensão.
- **Kindle com DRM:** o leitor não abre.

## Desenvolvimento

```powershell
npm test
npm run build:extension
```

Os testes (`test/`) cobrem:
- o pipeline de legendas e as frases inteiras;
- o tradutor do Google (lotes, sem 429);
- a repetição espaçada e o caderno de vocabulário (CSV, frases);
- as palavras do episódio;
- o dicionário;
- os motores Claude e DeepL;
- o leitor de EPUB;
- a correção de ditado e shadowing;
- a leitura da URL do player do Stremio;
- as legendas do YouTube (escolha da faixa, URL com o token, formato json3);
- os formatos de legenda das outras plataformas (TTML, WebVTT, JSON do bilibili e do edX) e a escolha da faixa;
- a leitura dos manifestos: Netflix, Prime Video, Disney+ (HLS), Max (DASH), bilibili, Udemy, Vimeo e edX;
- os códigos de idioma do OpenSubtitles (`deu` e `ger`);
- a API HTTP do addon.

Tudo é testado com serviços falsos.

Para testar a interface sem instalar nada, use as páginas de desenvolvimento com `npm start` rodando:
- `/mock-stremio.html?cfg=<cfg>` imita o player do Stremio Web com o overlay;
- `/mock-page.html` testa o ajudante de páginas.

**Bateria de paridade.** O Stremio é a referência: toda adaptação precisa passar nas mesmas 22 checagens (legenda, tradução, áudio original, recorte de áudio, tooltip, salvar frase com áudio, navegação, modos de tradução, loop, ocultar, velocidade, transcrição, palavras do episódio, ditado, assistir depois e nenhum erro). Com `npm start` rodando:

1. No `/mock-stremio.html`, rode no console: `await (0, eval)(await (await fetch('/dev-parity.js')).text())`.
2. Num vídeo do YouTube, inicie o servidor liberando o site (`ALLOWED_ORIGINS=https://www.youtube.com npm start`); o overlay de desenvolvimento entra pelo console (o YouTube exige Trusted Types):

```js
const p = trustedTypes.createPolicy('sll-dev', { createScript: (s) => s });
const load = async (f) => (0, eval)(p.createScript(await (await fetch('http://localhost:7000/' + f)).text()));
await load('dev-youtube.js');   // espere as legendas aparecerem
await load('dev-parity.js');
```

3. Nos outros sites é igual, com `dev-sites.js` no lugar de `dev-youtube.js`. O Chrome só deixa a página falar com o `localhost` depois de um clique na própria página: se o `fetch` falhar, crie um botão que faça o `fetch` e clique nele uma vez. Nos sites que leem o manifesto (Netflix, Disney+, Prime Video, Max, bilibili, Udemy), injete antes de dar play, porque a extensão de verdade já está na página desde o começo.

O resultado é um objeto com `PASS` ou `FAIL` por checagem. A tela cheia não é testada pela bateria.

Estrutura:
- `src/` tem a lógica compartilhada e o servidor do addon;
- `extension/` tem a extensão; o `build.js` copia a lógica compartilhada para `dist/extension/lib`;
- no YouTube, `youtube-main.js` roda no mundo da página (API do player e token das legendas) e `youtube-host.js` liga o overlay a ele;
- nos outros sites, `sites-main.js` (mundo da página, com os leitores de manifesto de `src/streams.js`) descobre e baixa as faixas, e `sites-host.js` liga o overlay; `src/sites.js` diz qual site e qual vídeo é;
- `public/` tem as páginas do addon.

Variáveis do servidor: `PORT` (7000), `HOST` (127.0.0.1), `DATA_DIR` (`./data`), `SUBTITLE_ADDONS` (padrão `https://opensubtitles-v3.strem.io`), `ALLOWED_ORIGINS` (outras origens de navegador liberadas, separadas por vírgula; os apps web do Stremio e as páginas do próprio addon já são liberados, e os demais sites recebem `403`).
