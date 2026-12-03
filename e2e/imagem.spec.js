import { test, expect } from '@playwright/test'

const secao = (page, titulo) => page.locator('#grupos details:not([hidden])', { has: page.locator('summary', { hasText: new RegExp(`^${titulo}$`) }) }).evaluate((d) => { d.open = true })

// PNG gerado na página: fundo branco, quadrado laranja e círculo azul com borda preta
async function desenho(page) {
  const b64 = await page.evaluate(async () => {
    const cv = new OffscreenCanvas(400, 300), g = cv.getContext('2d')
    g.fillStyle = '#fff'; g.fillRect(0, 0, 400, 300)
    g.fillStyle = '#e8823a'; g.fillRect(40, 40, 160, 160)
    g.fillStyle = '#3b5fa8'; g.beginPath(); g.arc(280, 160, 80, 0, 7); g.fill()
    g.lineWidth = 6; g.strokeStyle = '#111'; g.stroke(); g.strokeRect(40, 40, 160, 160)
    const blob = await cv.convertToBlob({ type: 'image/png' })
    const u8 = new Uint8Array(await blob.arrayBuffer())
    let s = ''; for (const x of u8) s += String.fromCharCode(x)
    return btoa(s)
  })
  return { name: 'desenho.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') }
}

test('imagem: desenho vira hachura por caneta + contorno, e baixa um G-code por caneta', async ({ page }) => {
  await page.goto('index.html#imagem')
  await expect(page.locator('#vista-foto')).toBeVisible() // a Imagem abre na vista Foto
  await page.locator('#vista-pagina').click()
  await page.getByLabel('Arquivo de imagem').setInputFiles(await desenho(page))
  // só converte no botão, com estimativa antes
  await expect(page.locator('.im-converter')).toContainText('leva ≈')
  await page.waitForTimeout(400)
  expect(await page.locator('#previa g[data-camada] path').count()).toBe(0)
  await page.getByRole('button', { name: 'Converter' }).click()
  await page.waitForSelector('#previa g[data-camada="contorno"] path', { timeout: 20000 })
  const camadas = await page.locator('#previa g[data-camada]').evaluateAll((gs) => gs.map((g) => g.dataset.camada))
  expect(camadas.at(-1)).toBe('contorno')
  expect(camadas.length).toBeGreaterThan(2) // laranja e azul pedem mais de uma caneta

  // a tabela de cores mostra a mistura escolhida para cada cor
  await secao(page, 'Cores e paleta')
  await expect(page.locator('.im-grupo').first()).toBeVisible()
  await expect(page.locator('.im-linha-paleta').first()).toBeAttached()

  // engrossar o contorno multiplica os traços dele
  const n1 = await page.locator('#previa g[data-camada="contorno"] path').count()
  await secao(page, 'Contorno')
  await page.locator('#grupos details[open] .controle[data-chave="passadas"] input').fill('3')
  await expect(page.locator('#avisos')).toContainText('clique em Converter')
  await page.getByRole('button', { name: 'Converter' }).click()
  await expect.poll(() => page.locator('#previa g[data-camada="contorno"] path').count(), { timeout: 20000 }).toBe(3 * n1)

  // um arquivo por caneta
  const baixados = []
  page.on('download', (d) => baixados.push(d.suggestedFilename()))
  await page.getByRole('button', { name: 'Um G-code por caneta' }).click()
  await expect.poll(() => baixados.length, { timeout: 20000 }).toBeGreaterThan(1)
  expect(baixados.every((n) => /^imagem-p1-\d-[a-z0-9-]+\.gcode$/.test(n))).toBe(true)
})

test('imagem: caneta nova no estojo aparece nas outras oficinas', async ({ page }) => {
  await page.goto('index.html#imagem')
  await secao(page, 'Canetas')
  page.once('dialog', (d) => d.accept('Verde musgo'))
  await page.getByRole('button', { name: 'Nova caneta' }).click()
  await expect(page.getByLabel('Nome da caneta').last()).toHaveValue('Verde musgo')
  const salvo = await page.evaluate(() => JSON.parse(localStorage.getItem('writer.estojo')))
  expect(salvo['verde-musgo'].nome).toBe('Verde musgo')
  await page.goto('index.html#letra')
  await page.reload()
  await expect(page.locator('select option', { hasText: 'Verde musgo' }).first()).toBeAttached()
})

// desenho de linha: grade de traços pretos finos sobre papel
async function linhas(page) {
  const b64 = await page.evaluate(async () => {
    const cv = new OffscreenCanvas(400, 300), g = cv.getContext('2d')
    g.fillStyle = '#fff'; g.fillRect(0, 0, 400, 300); g.strokeStyle = '#111'; g.lineWidth = 4
    for (let k = 0; k < 6; k++) { g.beginPath(); g.moveTo(30, 30 + k * 45); g.bezierCurveTo(150, k * 45, 250, 60 + k * 45, 370, 30 + k * 45); g.stroke() }
    const blob = await cv.convertToBlob({ type: 'image/png' })
    const u8 = new Uint8Array(await blob.arrayBuffer())
    let s = ''; for (const x of u8) s += String.fromCharCode(x)
    return btoa(s)
  })
  return { name: 'linhas.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') }
}

test('imagem: desenho a traço segue a linha central e o elemento do laço muda a caneta', async ({ page }) => {
  test.setTimeout(60000) // duas conversões: com a suíte inteira em paralelo, 30 s fica no limite
  await page.goto('index.html#imagem')
  await page.getByLabel('Arquivo de imagem').setInputFiles(await linhas(page))
  await page.locator('#grupos details[open] .controle[data-chave="modo"] select').selectOption({ label: 'desenho a traço' })
  await expect(page.locator('#grupos details:not([hidden]) > summary', { hasText: /^Traço$/ })).toBeVisible()
  await expect(page.locator('#grupos details:not([hidden]) > summary', { hasText: /^Contorno$/ })).toHaveCount(0)
  await secao(page, 'Traço')
  await page.getByLabel('caneta das linhas').selectOption({ label: 'vermelha (rubrica)' })
  await page.locator('#vista-pagina').click()
  await page.getByRole('button', { name: 'Converter' }).click()
  await page.waitForSelector('#previa g[data-camada] path', { timeout: 30000 })
  const antes = await page.locator('#previa g[data-camada]').evaluateAll((gs) => gs.map((g) => g.dataset.camada))

  // na vista Foto, um laço em volta do lado esquerdo vira elemento; no painel Elementos, caneta sépia
  await page.locator('#vista-foto').click()
  await page.locator('.fv-barra button[data-f="laco"]').click()
  const tela = page.locator('.fv-tela'), b = await tela.boundingBox()
  const em = (fx, fy) => page.mouse.move(b.x + b.width * fx, b.y + b.height * fy)
  await em(0.05, 0.05); await page.mouse.down()
  for (const [x, y] of [[0.45, 0.05], [0.45, 0.95], [0.05, 0.95], [0.05, 0.06]]) await em(x, y)
  await page.mouse.up()
  await secao(page, 'Elementos')
  await expect(page.locator('.im-regiao')).toHaveCount(1)
  await page.locator('.im-editor-el label.linha-campo select').first().selectOption({ label: 'sépia' })
  await page.locator('#vista-pagina').click()
  await page.getByRole('button', { name: 'Converter' }).click()
  await expect.poll(() => page.locator('#previa g[data-camada="sepia"] path').count(), { timeout: 30000 }).toBeGreaterThan(0)
  expect(antes).toEqual(['vermelha'])
})

// "foto": degradê com um disco escuro e listras finas (textura de foto, sem coluna lisa)
async function foto(page) {
  const b64 = await page.evaluate(async () => {
    const cv = new OffscreenCanvas(400, 300), g = cv.getContext('2d')
    const gr = g.createLinearGradient(0, 0, 400, 0); gr.addColorStop(0, '#d8c9b0'); gr.addColorStop(1, '#8a8f96')
    g.fillStyle = gr; g.fillRect(0, 0, 400, 300)
    g.fillStyle = '#3a2c22'; g.beginPath(); g.arc(200, 150, 70, 0, 7); g.fill()
    g.fillStyle = 'rgba(255,255,255,0.08)'; for (let y = 0; y < 300; y += 3) g.fillRect(0, y, 400, 1)
    const blob = await cv.convertToBlob({ type: 'image/jpeg', quality: 0.9 })
    const u8 = new Uint8Array(await blob.arrayBuffer())
    let s = ''; for (const x of u8) s += String.fromCharCode(x)
    return btoa(s)
  })
  return { name: 'foto.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') }
}

test('imagem: vista Foto mostra a área útil e a plotagem ao vivo; 4 folhas viram 4 páginas e 4 G-codes', async ({ page }) => {
  await page.goto('index.html#imagem')
  await page.getByLabel('Arquivo de imagem').setInputFiles(await foto(page))
  await page.locator('#grupos details[open] .controle[data-chave="modo"] select').selectOption({ label: 'foto em gravura' })
  await expect(page.locator('#vista-foto')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.fv-nota')).toContainText('área útil')
  // sem Converter: com a foto escondida, sobra só a plotagem ao vivo na tela
  await page.getByRole('switch', { name: 'foto original' }).uncheck()
  const escuros = () => page.locator('.fv-tela').evaluate((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let k = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 80 && d[i + 1] < 80) k++; return k })
  await expect.poll(escuros, { timeout: 15000 }).toBeGreaterThan(200)
  // 4 folhas: grade, 4 páginas e um G-code por folha
  await secao(page, 'Imagem')
  await page.locator('#grupos details[open] .controle[data-chave="folhas"] input').fill('4')
  await expect(page.locator('.im-resumo-mesa')).toContainText(/folhas/)
  await page.locator('#vista-pagina').click()
  await page.getByRole('button', { name: 'Converter' }).click()
  await page.waitForSelector('#previa g[data-camada="tom"] path', { timeout: 30000 })
  const n = Number((await page.locator('#pag-info').textContent()).match(/de (\d+)/)[1])
  expect(n).toBeGreaterThan(1)
  expect(n).toBeLessThanOrEqual(4)
  const baixados = []
  page.on('download', (d) => baixados.push(d.suggestedFilename()))
  await page.locator('#exportar summary', { hasText: 'Todas as páginas' }).click()
  await page.getByRole('button', { name: 'Todos os G-code' }).click()
  await expect.poll(() => baixados.length, { timeout: 20000 }).toBe(n)
})

test('imagem: vista Foto mostra a original, gira 90° e restaura os tons', async ({ page }) => {
  await page.goto('index.html#imagem')
  await page.getByLabel('Arquivo de imagem').setInputFiles(await desenho(page))
  await expect(page.locator('.grupo-fixo')).toContainText('desenho.png')
  await expect(page.locator('.grupo-fixo .im-original')).toBeVisible()
  await page.getByRole('button', { name: '↻ 90°' }).click()
  await expect(page.locator('.fv-nota')).toContainText(/giro (90|180|270)°/)
  await expect(page.getByRole('switch', { name: 'foto original' })).toBeChecked()
  await page.locator('#grupos select').first().selectOption({ label: 'foto em gravura' })
  await secao(page, 'Foto')
  await expect(page.getByRole('button', { name: 'Restaurar tons' })).toBeVisible()
  await expect(page.locator('.grupo-fixo .im-original')).toBeVisible() // a original segue à vista com outra seção aberta
  await page.getByRole('button', { name: 'Aumentar zoom' }).click()
  await expect(page.locator('#zoom-valor')).toHaveText('150 %')
  await expect(page.locator('#previas')).toHaveClass(/com-zoom/)
  await page.locator('#zoom-valor').click()
})
