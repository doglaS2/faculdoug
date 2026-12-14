## ADDED Requirements

### Requirement: Landing Routes

The web app SHALL serve the landing at `/` to visitors without a session and at `/sobre` to everyone, and SHALL send an authenticated user who opens `/` to `/app`.

#### Scenario: Visitor opens the root path

- **GIVEN** a browser without a student session
- **WHEN** it opens `/`
- **THEN** the path stays `/`
- **AND** the page shows `[data-landing]` with the heading "O semestre numa tela só"

#### Scenario: Authenticated user opens the root path

- **GIVEN** a browser with a valid student session
- **WHEN** it opens `/`
- **THEN** it ends on `/app`

#### Scenario: About path ignores the session

- **WHEN** a browser opens `/sobre`, with or without a student session
- **THEN** the page shows `[data-landing]`

### Requirement: Approved Source Fidelity

The landing SHALL be a literal port of the approved ScrollCraft v14 source, changed only by the adaptations listed in the design of this change. Its visible text SHALL equal the source text.

#### Scenario: Text matches the approved source

- **GIVEN** the approved v14 build and the ported build, both with `?bg=off`
- **WHEN** the text content of `main#topo` is read in each, with runs of whitespace collapsed
- **THEN** both texts are equal

#### Scenario: Layout matches at the reference viewports

- **WHEN** screenshots of the source and of the port are taken at 1863×925, 1440×900 and 390×844, at the top and with each act pinned
- **THEN** every pair shows the same layout, colors and text, with no difference listed in the pull request

### Requirement: Desktop Split Story

On viewports wider than 860 px the landing SHALL show a pinned split stage, with the dark "Sem" side and the light "Com o faculdoug" side, through six acts in this order: `abertura`, `inicio`, `grade`, `travessia`, `calendario`, `entrar`. A progress rail between the sides SHALL show one clickable stop per act.

#### Scenario: Six acts in order

- **WHEN** the landing is open at 1440×900
- **THEN** the sections `#abertura`, `#inicio`, `#grade`, `#travessia`, `#calendario` and `#entrar` exist in this order
- **AND** `nav.divider` contains six `a.rail__stop`

#### Scenario: Rail stop scrolls to its act

- **WHEN** the fourth `a.rail__stop` receives a click event at 1440×900
- **AND** the smooth scroll settles, with `scrollY` equal in two readings 300 ms apart
- **THEN** the top of `#travessia` is at the top of the viewport, within 2 px

### Requirement: Phone Curtain Flow

On viewports up to 860 px wide the landing SHALL run the acts as the curtain flow of the source, with a progress bar at the top, no side rail and no WebGL canvas.

#### Scenario: Phone layout

- **WHEN** the landing is open at 390×844
- **THEN** `.mrail` is visible
- **AND** `[data-landing]` contains no `canvas`

### Requirement: Animated Background

On viewports wider than 860 px the landing SHALL draw the WebGL background of the source (two Aurora layers and the "Fios" threads), frozen while the page scrolls and stepped down by the frame-rate guard. The query `?bg=off` SHALL turn it off, and `?bg=full` and `?fps` SHALL behave as in the source.

#### Scenario: Background on desktop

- **WHEN** the landing is open at 1440×900 without query parameters
- **THEN** `[data-landing]` contains three `canvas` elements

#### Scenario: Background turned off

- **WHEN** the landing is open at 1440×900 with `?bg=off`
- **THEN** `[data-landing]` contains no `canvas`

#### Scenario: Full background flag

- **WHEN** the landing is open at 1440×900 with `?bg=full`
- **THEN** `[data-landing]` contains three `canvas` elements

#### Scenario: Frame-rate meter flag

- **WHEN** the landing is open at 1440×900 with `?fps`
- **THEN** `.fps` exists and its text is "medindo" or contains "fps"

### Requirement: Reduced Motion

With `prefers-reduced-motion: reduce` the landing SHALL behave as the source: on viewports up to 860 px it SHALL keep the flat flow with all content visible, and on wider viewports it SHALL keep the pinned acts while scroll cues change only opacity, without movement.

#### Scenario: Content visible under reduced motion on a phone

- **GIVEN** the browser prefers reduced motion and the viewport is 390×844
- **WHEN** the visitor scrolls the landing to the end
- **THEN** every `[data-sc-cue]` and every `[data-sc-reveal]` has computed opacity `1`

#### Scenario: No cue movement under reduced motion on desktop

- **GIVEN** the browser prefers reduced motion and the viewport is 1440×900
- **WHEN** the visitor scrolls the landing to the end in steps of one viewport height
- **THEN** after each step every `[data-sc-cue]` has an inline `transform` that is empty or `none`

### Requirement: Brand And Footer

The landing SHALL write the brand as the text "FaculDoug" in the display font, SHALL show no logo image, and SHALL end with the footer "Projeto independente de Douglas Siqueira", where "Douglas Siqueira" links to `https://github.com/doglaS2` in a new tab.

#### Scenario: Brand as text

- **WHEN** the landing is open
- **THEN** `.signature__name` reads "FaculDoug" and its computed font family starts with "Syne Variable"
- **AND** `[data-landing]` contains no `img`

#### Scenario: Footer link

- **WHEN** the landing is open
- **THEN** `.foot` reads "Projeto independente de Douglas Siqueira"
- **AND** its link has `href="https://github.com/doglaS2"`, `target="_blank"` and `rel="noopener noreferrer"`

### Requirement: Login Entry From The Landing

Both "Entrar" calls to action of the landing SHALL navigate to `/login` without a page reload, and the landing SHALL NOT contain a login form of its own.

#### Scenario: Closing call to action opens the login page

- **WHEN** the visitor clicks `[data-open-login="close"]`, whose text is "Entrar"
- **THEN** the path becomes `/login`
- **AND** `#login-matricula` is shown

#### Scenario: Hero call to action opens the login page

- **WHEN** the visitor clicks `[data-open-login="hero"]`
- **THEN** the path becomes `/login`

#### Scenario: Closing the login page returns to the landing

- **GIVEN** a visitor on `/login`
- **WHEN** they click `#close-login-modal`
- **THEN** the path becomes `/` and `[data-landing]` is shown

### Requirement: Landing Styles Stay On The Landing

The landing stylesheet and the `sc-landing` class on the root element SHALL be active only while the landing is mounted. After the visitor leaves it without a reload, no landing rule SHALL apply to any other route. The landing SHALL render the same in the app's light and dark themes.

#### Scenario: Leaving the landing without a reload

- **GIVEN** a visitor who opened the landing
- **WHEN** they click "Entrar", log in on `/login` and open `/app/cadeiras/m101` through client navigation
- **THEN** no enabled stylesheet has a rule whose selector contains `sc-landing`
- **AND** the root element has neither the `sc-landing` nor the `sc-ready` class, and no `--sz` property
- **AND** `window.ScrollCraft.instances.length` is `0`
- **AND** the heading of `[data-section="tarefas"]` has a computed font size of 16 px

#### Scenario: Stylesheet active on the landing

- **WHEN** the landing is open
- **THEN** exactly one enabled stylesheet has a top-level rule with selector `html.sc-landing`
- **AND** the root element has the class `sc-landing`

#### Scenario: App theme does not change the landing

- **WHEN** the landing is opened once with the light theme and once with the dark theme
- **THEN** the computed `background-color` of `.side.com` and `.side.sem` in the first act, the `color` of `.hero-h1` and the `color` of the first visible `.num` are equal in both

### Requirement: Same-Origin Landing Under The Current Policy

The landing SHALL load only same-origin scripts, styles, fonts and images, SHALL make no request to another origin, and SHALL run under the current app page Content Security Policy without violations.

#### Scenario: No policy violation on the landing

- **WHEN** the browser opens `/sobre` at 1440×900 and waits for `document.fonts.ready`
- **THEN** the page reports no Content Security Policy violation

#### Scenario: Every resource from the same origin

- **WHEN** a visitor opens the landing at 1440×900 and scrolls to the end
- **THEN** every entry of `performance.getEntriesByType('resource')` has the origin of the page

### Requirement: Landing In Its Own Chunk

The landing and its scroll engine SHALL load only through the lazy landing chunk, and the landing styles SHALL ship in exactly one CSS file of that chunk. The chunk check SHALL fail otherwise.

#### Scenario: Engine reachable from the app entry

- **GIVEN** a build manifest where a chunk reachable from the entry imports `scrollcraft`
- **WHEN** the chunk check runs
- **THEN** it reports the problem and exits with a non-zero code

#### Scenario: Landing styles split in two files

- **GIVEN** a build manifest where the landing chunk lists two CSS files
- **WHEN** the chunk check runs
- **THEN** it reports the problem and exits with a non-zero code

### Requirement: Fictitious Illustration Data

The scenes of the landing SHALL show only the fictitious data of the approved source and SHALL NOT read the API or the local database.

#### Scenario: Landing makes no API request

- **WHEN** a visitor without a session opens `/` and scrolls to the end
- **THEN** every resource entry of the page whose path starts with `/api/` is `GET /api/session`, the session check of the root gate

### Requirement: Landing Accessibility

The landing SHALL have no serious or critical axe violation other than color contrast, at 1440×900 and at 390×844, and every rail stop SHALL have an accessible name.

#### Scenario: Axe on desktop and phone

- **WHEN** axe runs on the landing with the color-contrast rule off, at 1440×900 and at 390×844
- **THEN** it reports no serious or critical violation

#### Scenario: Rail stops are named

- **WHEN** the landing is open at 1440×900
- **THEN** every `a.rail__stop` has an `aria-label` that starts with "Ir para "
