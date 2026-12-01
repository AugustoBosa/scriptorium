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

test('imagem: desenho a traço segue a linha central e a região pintada muda a caneta', async ({ page }) => {
  await page.goto('index.html#imagem')
  await page.getByLabel('Arquivo de imagem').setInputFiles(await linhas(page))
  await page.locator('#grupos details[open] .controle[data-chave="modo"] select').selectOption({ label: 'desenho a traço' })
  await expect(page.locator('#grupos details:not([hidden]) > summary', { hasText: /^Traço$/ })).toBeVisible()
  await expect(page.locator('#grupos details:not([hidden]) > summary', { hasText: /^Contorno$/ })).toHaveCount(0)
  await secao(page, 'Traço')
  await page.getByLabel('caneta das linhas').selectOption({ label: 'vermelha (rubrica)' })
  await page.getByRole('button', { name: 'Converter' }).click()
  await page.waitForSelector('#previa g[data-camada] path', { timeout: 30000 })
  const antes = await page.locator('#previa g[data-camada]').evaluateAll((gs) => gs.map((g) => g.dataset.camada))

  // pinta uma região sobre o lado esquerdo das linhas com a caneta sépia
  await secao(page, 'Regiões')
  await page.getByRole('button', { name: 'Nova região' }).click()
  await page.locator('.im-regiao select').selectOption({ label: 'sépia' })
  const tela = page.getByLabel('Imagem para pintar regiões')
  const b = await tela.boundingBox()
  await page.mouse.move(b.x + b.width * 0.15, b.y + b.height * 0.2)
  await page.mouse.down()
  for (let k = 0; k <= 10; k++) await page.mouse.move(b.x + b.width * (0.15 + 0.03 * k), b.y + b.height * (0.2 + 0.05 * k))
  await page.mouse.up()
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

test('imagem: foto em gravura mostra a prévia dos tons e gera tom + contorno numa caneta', async ({ page }) => {
  await page.goto('index.html#imagem')
  await page.getByLabel('Arquivo de imagem').setInputFiles(await foto(page))
  await page.locator('#grupos details[open] .controle[data-chave="modo"] select').selectOption({ label: 'foto em gravura' })
  await secao(page, 'Foto')
  await expect(page.getByLabel('Prévia dos tons')).toBeVisible()
  await expect.poll(() => page.getByLabel('Prévia dos tons').evaluate((c) => c.width)).toBe(240)
  await page.getByRole('button', { name: 'Converter' }).click()
  await page.waitForSelector('#previa g[data-camada="tom"] path', { timeout: 30000 })
  await expect(page.locator('#previa g[data-camada="linhas"] path').first()).toBeAttached()
  const canetas = await page.locator('#previa g[data-camada]').evaluateAll((gs) => gs.map((g) => g.dataset.camada))
  expect(canetas.sort()).toEqual(['linhas', 'tom'])
})
