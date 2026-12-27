import { expect, test, type Page } from '@playwright/test'

const run = Date.now()

async function createAccount(page: Page, name: string) {
  await page.getByRole('button', { name: 'Create an account' }).click()
  await page.getByLabel('Email').fill(`${name.toLowerCase()}-${run}@example.com`)
  await page.getByLabel('Password').fill('correct-horse')
  await page.getByRole('button', { name: 'Create account' }).click()
  await page.getByLabel('Your name').fill(name)
  await page.getByRole('button', { name: 'Continue' }).click()
}

/** Moves a plan's last update into the past, in the emulator only, so it has gone quiet. */
async function quietSince(title: string, days: number) {
  const root = 'http://127.0.0.1:8080/v1/projects/demo-onrecord/databases/(default)/documents'
  const headers = { Authorization: 'Bearer owner' }
  const found = await fetch(`${root}:runQuery`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ structuredQuery: {
      from: [{ collectionId: 'plans', allDescendants: true }],
      where: { fieldFilter: { field: { fieldPath: 'title' }, op: 'EQUAL', value: { stringValue: title } } },
    } }),
  })
  const then = new Date(Date.now() - days * 86_400_000 - 3_600_000).toISOString()
  for (const { document } of (await found.json()) as { document: { name: string } }[])
    await fetch(`http://127.0.0.1:8080/v1/${document.name}?updateMask.fieldPaths=lastUpdateAt`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ fields: { lastUpdateAt: { timestampValue: then } } }),
    })
}

/** Looks through everything the browser has stored for some words. */
async function holdsOnDevice(words: string) {
  for (const { name } of await indexedDB.databases()) {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const open = indexedDB.open(name!)
      open.onsuccess = () => resolve(open.result)
    })
    for (const store of db.objectStoreNames) {
      const rows = await new Promise<unknown[]>((resolve) => {
        const all = db.transaction(store).objectStore(store).getAll()
        all.onsuccess = () => resolve(all.result)
      })
      if (JSON.stringify(rows).includes(words)) return true
    }
  }
  return false
}

/** Opens the folded-away actions on a plan, as a person would. */
async function more(page: Page) {
  const menu = page.locator('details.more')
  if ((await menu.getAttribute('open')) === null) await menu.getByText('More', { exact: true }).click()
}

/** Picks whose plans a phone is showing in a group. */
async function plansOf(page: Page, name: string) {
  await page.getByRole('button', { name: 'Everyone’s plans' }).click()
  await page.getByRole('button', { name, exact: true }).click()
}

test('two people on two phones end up in the same group', async ({ browser }) => {
  test.setTimeout(90_000)
  const ada = await (await browser.newContext()).newPage()
  const ben = await (await browser.newContext()).newPage()
  const problems: string[] = []
  for (const page of [ada, ben]) page.on('pageerror', (e) => problems.push(e.message))

  await ada.goto('/')
  await createAccount(ada, 'Ada')
  await ada.getByRole('link', { name: 'Friends' }).click()
  await expect(ada.getByText('Plans are easier with friends.')).toBeVisible()
  await ada.getByRole('link', { name: 'Create a group' }).click()
  await ada.getByLabel('Group name').fill('The usual four')
  await ada.getByRole('button', { name: 'Create group' }).click()
  await ada.getByRole('button', { name: 'Make an invite link' }).click()
  const link = await ada.getByTestId('invite-link').innerText()
  const group = new URL(ada.url()).pathname.split('/')[2]

  await ben.goto(link)
  await expect(ben.getByRole('heading', { name: 'The usual four' })).toBeVisible()
  await expect(ben.getByText('Ada invited you')).toBeVisible()
  await createAccount(ben, 'Ben')
  await ben.getByRole('button', { name: 'Join group' }).click()
  await ben.getByRole('button', { name: 'Everyone’s plans' }).click()
  await ada.getByRole('button', { name: 'Everyone’s plans' }).click()
  await expect(ben.locator('.who button')).toHaveText(['You', 'Ada'])
  await expect(ada.locator('.who button')).toHaveText(['You', 'Ben'])

  // Ben adds a plan for the group and a private one.
  await ben.getByRole('link', { name: 'Friends' }).click()
  await ben.getByRole('link', { name: 'Your 2027' }).click()
  await expect(ben.getByText('Nothing on record yet.')).toBeVisible()
  await ben.getByRole('link', { name: 'Add a plan' }).click()
  await ben.getByLabel('Plan', { exact: true }).fill('Run a 10k')
  await ben.getByLabel('Target', { exact: true }).fill('10')
  await ben.getByLabel('Unit', { exact: true }).fill('km')
  await ben.getByLabel('So far').fill('6')
  await ben.getByLabel('The usual four').check()
  await ben.getByRole('button', { name: 'Add plan' }).click()
  await expect(ben.getByRole('heading', { name: 'Run a 10k' })).toBeVisible()
  await expect(ben.getByText('6 of 10 km')).toBeVisible()
  await more(ben)
  await ben.getByRole('link', { name: 'Edit' }).click()
  await ben.getByLabel('Plan', { exact: true }).fill('Run a 12k')
  await ben.getByRole('button', { name: 'Save' }).click()
  await expect(ben.getByRole('heading', { name: 'Run a 12k' })).toBeVisible()

  await ben.getByRole('link', { name: 'Your 2027' }).click()
  await ben.getByRole('link', { name: 'Add a plan' }).click()
  await ben.getByLabel('Plan', { exact: true }).fill('A secret thing')
  await ben.getByLabel('Simple').check()
  await ben.getByLabel('Private').check()
  await expect(ben.getByText('Your friends can’t see this.')).toBeVisible()
  await ben.getByRole('button', { name: 'Add plan' }).click()
  await more(ben)
  await ben.getByRole('button', { name: 'Delete plan' }).click()
  await ben.getByRole('button', { name: 'Delete plan' }).click()
  await expect(ben.getByRole('link', { name: /Run a 12k/ })).toBeVisible()
  await expect(ben.getByText('A secret thing')).toBeHidden()

  // Update, ask for help, drop, bring back, and Ada sees it happen.
  await ben.getByRole('link', { name: /Run a 12k/ }).click()
  await ben.getByRole('link', { name: 'Add an update' }).click()
  await ben.getByLabel(/Where are you now/).fill('8')
  await ben.getByLabel('Note (optional)').fill('Legs are dead.')
  await ben.getByRole('button', { name: 'Add update' }).click()
  await expect(ben.getByText('8 of 10 km. Legs are dead.')).toBeVisible()
  await more(ben)
  await ben.getByRole('button', { name: 'Ask for help' }).click()
  await expect(ben.getByText('Asked for help.', { exact: true })).toBeVisible()
  await more(ben)
  await ben.getByRole('link', { name: 'Drop it' }).click()
  await ben.getByRole('button', { name: 'Drop it on record' }).click()
  await expect(ben.getByText('Write at least 3 characters.')).toBeVisible()
  await ben.getByLabel('What happened?').fill('Work is mad this month.')
  await ben.getByRole('button', { name: 'Drop it on record' }).click()
  await expect(ben.getByText('Thanks for being honest about it.')).toBeVisible()
  await ada.getByRole('button', { name: 'Latest' }).click()
  await expect(ada.getByText('Ben dropped a plan, today')).toBeVisible()
  await expect(ada.getByText('“Work is mad this month.”')).toBeVisible()
  await expect(ada.getByText('A secret thing')).toBeHidden()
  await ben.getByRole('button', { name: 'Bring it back' }).click()
  await expect(ada.getByText('Ben brought back a plan, today')).toBeVisible()

  // Focus, "saw it", an ask to start together and a sealed guess, each seen from the other phone.
  await ben.goto('/')
  await ben.getByRole('link', { name: /Run a 12k/ }).click()
  await more(ben)
  await ben.getByRole('button', { name: 'Make this month’s focus' }).click()
  await expect(ben.getByRole('button', { name: 'Remove from focus' })).toBeVisible()
  await plansOf(ada, 'Ben')
  await expect(ada.getByText('This month’s focus')).toBeVisible()
  await ada.getByRole('button', { name: 'Latest' }).click()
  await ada.getByRole('button', { name: 'Saw it' }).first().click()
  await expect(ada.getByText('You saw this')).toBeVisible()
  await ben.goto(`/g/${group}`)
  await ben.getByRole('button', { name: 'Latest' }).click()
  await expect(ben.getByText('Ada saw this')).toBeVisible()
  await ben.getByRole('button', { name: 'Everyone’s plans' }).click()
  await ben.getByRole('button', { name: 'Ask a friend to start with you' }).click()
  await ben.getByLabel('The first step').fill('Walk on Saturday')
  await ben.getByLabel('By', { exact: true }).fill('2027-01-20')
  await ben.getByRole('button', { name: 'Ask them' }).click()
  await expect(ben.getByText('No answer yet.')).toBeVisible()
  await ada.getByRole('button', { name: 'Yes' }).click()
  await expect(ada.getByText('You said yes.')).toBeVisible()
  await expect(ben.getByText('Ada said yes.')).toBeVisible()
  await plansOf(ada, 'Ben')
  await ada.getByRole('button', { name: 'Guess something about their year' }).click()
  await ada.getByLabel('Your guess about Ben’s year').fill('You will move house.')
  await ada.getByRole('button', { name: 'Seal my guess' }).click()
  await expect(ada.getByText('Your guess about their year is sealed.')).toBeVisible()
  await expect.poll(() => ada.evaluate(holdsOnDevice, 'You will move house.')).toBe(false)

  // Three weeks pass for one of Ben's plans: Ada knocks, and Ben hears of it.
  await quietSince('Run a 12k', 30)
  await ada.getByRole('button', { name: 'Latest' }).click()
  await expect(ada.getByText('Ben has gone quiet')).toBeVisible()
  await ada.getByRole('button', { name: 'Knock knock' }).click()
  await expect(ada.getByRole('button', { name: 'Knocked' })).toBeDisabled()
  await ben.goto('/')
  await expect(ben.getByText('Ada knocked')).toBeVisible()
  await expect(ben.getByText('Quiet for 30 days')).toBeVisible()

  // Ada witnesses Ben's plan, and they share one plan for the whole group.
  await ben.getByRole('link', { name: /Run a 12k/ }).click()
  await ben.getByRole('button', { name: 'Ask someone to be your witness' }).click()
  await ben.getByRole('button', { name: 'Ask Ada' }).click()
  await expect(ben.getByText('You asked Ada to be your witness.')).toBeVisible()
  await ada.goto(`/g/${group}`)
  await ada.getByRole('button', { name: 'I’ll do it' }).click()
  await expect(ben.getByText('Ada is your witness.')).toBeVisible()
  await plansOf(ada, 'Ben')
  await ada.getByRole('link', { name: 'Propose a plan for everyone' }).click()
  await ada.getByLabel('Plan', { exact: true }).fill('Go to Zanzibar together')
  await ada.getByLabel('Target (optional)').fill('2')
  await ada.getByLabel('Unit').fill('passports')
  await ada.getByRole('button', { name: 'Propose it' }).click()
  await expect(ada.getByText('In: Ada.')).toBeVisible()
  await ben.goto(`/g/${group}`)
  await ben.getByRole('link', { name: /Go to Zanzibar together/ }).click()
  await ben.getByRole('button', { name: 'I’m in' }).click()
  await ben.getByLabel(/Where are you all now/).fill('1')
  await ben.getByRole('button', { name: 'Add update' }).click()
  await expect(ben.getByText('Ben: 1 of 2 passports.')).toBeVisible()
  await ada.goto(`/g/${group}`)
  await expect(ada.getByRole('link', { name: /Go to Zanzibar together.*1 of 2 passports/ })).toBeVisible()

  // Done, and a fresh plan shows the other ways in.
  await ben.goto('/plans/new')
  await ben.getByLabel('Plan', { exact: true }).fill('Learn to swim')
  await ben.getByLabel('Simple').check()
  await ben.getByLabel('The usual four').check()
  await ben.getByRole('button', { name: 'Add plan' }).click()
  await ben.getByRole('heading', { name: 'Learn to swim' }).waitFor()
  // "Change it" is offered once locked; the address works before then.
  await ben.goto(`${ben.url()}/change`)
  await ben.getByLabel('Plan', { exact: true }).fill('Swim one length')
  await ben.getByRole('button', { name: 'Change my plan' }).click()
  await ben.getByRole('heading', { name: 'Swim one length' }).waitFor()
  await ada.getByRole('button', { name: 'Latest' }).click()
  await expect(ada.getByText('Ben changed a plan, today')).toBeVisible()
  await expect(ada.getByText('Swim one length')).toHaveCount(1)
  await ben.getByRole('link', { name: 'Your 2027' }).click()
  await expect(ben.locator('s', { hasText: 'Learn to swim' })).toBeVisible()
  await ben.getByRole('link', { name: /Swim one length/ }).click()
  await more(ben)
  await ben.getByRole('button', { name: 'Mark as done' }).click()
  await ben.getByRole('button', { name: 'Mark as done' }).click()
  await expect(ben.getByText('Done.', { exact: true })).toBeVisible()

  // Seal a letter. It can't be read again.
  await ben.goto('/letter')
  await ben.getByLabel('Your letter').fill('Did you do it?')
  await ben.getByRole('button', { name: 'Seal it' }).click()
  await ben.getByRole('button', { name: 'Seal my letter' }).click()
  await expect(ben.getByText('days until you can open it')).toBeVisible()
  await expect(ben.getByText('Did you do it?')).toBeHidden()
  // Nor may a copy stay behind on the phone, where it could be read before it opens.
  await expect.poll(() => ben.evaluate(holdsOnDevice, 'Did you do it?')).toBe(false)
  await plansOf(ada, 'Ben')
  await expect(ada.getByText('letter sealed')).toBeVisible()
  // Ada takes on Ben's goal with her own reason.
  await ada.getByRole('link', { name: 'Me too: Run a 12k' }).click()
  await expect(ada.getByLabel('Plan', { exact: true })).toHaveValue('Run a 12k')
  await expect(ada.getByLabel('Why this one? (optional)')).toHaveValue('')
  await ada.getByRole('button', { name: 'Add plan' }).click()
  await ada.getByRole('heading', { name: 'Run a 12k' }).waitFor()

  // Ben's year as a picture, without the private plan.
  await ben.goto('/wall')
  await expect(ben.getByRole('img', { name: /Run a 12k/ })).toBeVisible()
  await expect(ben.getByRole('img')).not.toHaveAttribute('alt', /A secret thing/)
  await ben.goto(ada.url().replace(/\/plans\/.*/, `/g/${group}`))

  // A stranger finds the shop window, asks, and gets in once Ada says yes. Then the two groups share a goal.
  await ada.goto(`/g/${group}/settings`)
  await ada.getByLabel('One line about your group').fill('We run on Saturdays')
  await ada.getByRole('button', { name: 'Open a shop window' }).click()
  const shopLink = await ada.getByTestId('invite-link').innerText()
  const cat = await (await browser.newContext()).newPage()
  cat.on('pageerror', (e) => problems.push(e.message))
  await cat.goto(shopLink)
  await expect(cat.getByText('We run on Saturdays')).toBeVisible()
  await expect(cat.getByText('2 people')).toBeVisible()
  await createAccount(cat, 'Cat')
  await cat.getByRole('button', { name: 'Ask to join' }).click()
  await expect(cat.getByText('You’ve asked.')).toBeVisible()
  await ada.goto(`/g/${group}`)
  await ada.getByRole('button', { name: 'Let Cat join' }).click()
  await expect(ada.getByText('You said yes.')).toBeVisible()
  await cat.goto('/friends')
  await cat.getByRole('button', { name: 'Join The usual four' }).click()
  await expect(cat.getByRole('heading', { name: 'The usual four' })).toBeVisible()

  await cat.goto('/groups/new')
  await cat.getByLabel('Group name').fill('Cat’s lot')
  await cat.getByRole('button', { name: 'Create group' }).click()
  await cat.getByRole('heading', { name: 'Cat’s lot' }).waitFor()
  await ada.goto(`/g/${group}/settings`)
  await ada.getByLabel('The goal').fill('Plant 100 trees')
  await ada.getByLabel('By', { exact: true }).fill('2027-06-30')
  await ada.getByRole('button', { name: 'Make the link' }).click()
  const goal = await ada.getByTestId('invite-link').filter({ hasText: '/goal/' }).innerText()
  await cat.goto(goal)
  await cat.getByRole('button', { name: 'Agree for Cat’s lot' }).click()
  await expect(cat.getByText('A goal with The usual four')).toBeVisible()
  await ada.goto(`/g/${group}`)
  await expect(ada.getByText('A goal with Cat’s lot')).toBeVisible()

  await ada.goto(`/g/${group}`)
  await ada.getByRole('link', { name: 'Manage group' }).click()
  await ada.getByRole('button', { name: 'Remove Ben' }).click()
  await ada.getByRole('button', { name: 'Remove Ben' }).click()
  await expect(ben.getByText('You’re not in this group.')).toBeVisible()
  await ben.goto(link)
  await expect(ben.getByText('This link no longer works.')).toBeVisible()

  await ben.goto('/settings')
  await ben.getByRole('button', { name: 'Delete my account' }).click()
  await ben.getByLabel('Your password').fill('correct-horse')
  await ben.getByRole('button', { name: 'Delete everything' }).click()
  await expect(ben.getByRole('button', { name: 'Continue with Google' })).toBeVisible()

  await ada.getByRole('button', { name: 'Leave group' }).click()
  await ada.getByRole('button', { name: 'Leave group' }).click()
  await ada.getByRole('link', { name: 'Friends' }).waitFor()
  await ada.getByRole('link', { name: 'Friends' }).click()
  await expect(ada.getByText('Plans are easier with friends.')).toBeVisible()
  expect(problems).toEqual([])
})

test('a saved letter survives opening it offline, and a lone account deletes cleanly', async ({ page, context }) => {
  test.setTimeout(90_000)
  await page.goto('/')
  await createAccount(page, 'Solo')
  await page.getByRole('link', { name: 'Your letter' }).click()
  await page.getByLabel('Your letter').fill('My long careful letter')
  await expect(page.getByText('Saved to your account.')).toBeVisible()
  await page.getByRole('link', { name: 'Your 2027' }).click()

  await context.setOffline(true)
  await page.getByRole('link', { name: 'Your letter' }).click()
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
  await expect(page.getByLabel('Your letter')).toHaveCount(0)
  await context.setOffline(false)
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByLabel('Your letter')).toHaveValue('My long careful letter')

  // Signing out in one tab leaves the other usable, with nothing kept on the device.
  const other = await context.newPage()
  await other.goto('/')
  await expect(other.getByRole('heading', { name: 'Your 2027', exact: true })).toBeVisible()
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(other.getByRole('button', { name: 'Continue with Google' })).toBeVisible()
  await expect.poll(() => other.evaluate(holdsOnDevice, 'Solo')).toBe(false)
  await other.getByLabel('Email').fill(`solo-${run}@example.com`)
  await other.getByLabel('Password').fill('correct-horse')
  await other.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(other.getByRole('heading', { name: 'Your 2027', exact: true })).toBeVisible()

  // The year in review is closed until 31 December 2027; then it tells the story in order.
  await other.goto('/plans/new')
  await other.getByLabel('Plan', { exact: true }).fill('Read more')
  await other.getByLabel('Simple').check()
  await other.getByRole('button', { name: 'Add plan' }).click()
  await more(other)
  await other.getByRole('button', { name: 'Mark as done' }).click()
  await other.getByRole('button', { name: 'Mark as done' }).click()
  await expect(other.locator('.history').getByText('Done.')).toBeVisible()
  await other.goto('/review')
  await expect(other.getByText('It opens on 31 December 2027')).toBeVisible()
  await other.clock.setFixedTime(new Date('2027-12-31T09:00:00Z'))
  await other.goto('/')
  await other.getByRole('link', { name: 'Your year is ready' }).click()
  await expect(other.locator('.history .entry')).toContainText(['Planned: Read more', 'Finished: Read more'])
  await expect(other.getByRole('img', { name: /Read more, Done/ })).toBeVisible()
  await other.screenshot({ path: 'test-results/review.png', fullPage: true })

  await other.goto('/settings')
  await other.getByRole('button', { name: 'Delete my account' }).click()
  await other.getByLabel('Your password').fill('correct-horse')
  await other.getByRole('button', { name: 'Delete everything' }).click()
  await expect(other.getByRole('button', { name: 'Continue with Google' })).toBeVisible()
})

test('Android gets an install button, and "Not now" is remembered', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('heading', { name: 'Put your 2027 on record.' }).waitFor()
  await expect(page.getByRole('button', { name: 'Install the app' })).toBeHidden()
  // A test browser never makes the offer itself, so stand in for it.
  await page.evaluate(() => dispatchEvent(Object.assign(new Event('beforeinstallprompt'), {
    prompt: async () => void (document.title = 'asked'),
  })))
  await page.getByRole('button', { name: 'Install the app' }).click()
  await expect(page).toHaveTitle('asked')
  await page.evaluate(() => dispatchEvent(Object.assign(new Event('beforeinstallprompt'), { prompt: async () => {} })))
  await page.getByRole('button', { name: 'Not now' }).click()
  await page.reload()
  await page.getByRole('heading', { name: 'Put your 2027 on record.' }).waitFor()
  await expect(page.getByRole('button', { name: 'Not now' })).toBeHidden()
})

test.describe('on an iPhone', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1' })
  test('the install steps are written out', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByText('Add to Home Screen')).toBeVisible()
    await page.screenshot({ path: 'test-results/install-iphone.png', fullPage: true })
  })
})
