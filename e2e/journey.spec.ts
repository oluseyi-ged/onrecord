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

test('two people on two phones end up in the same group', async ({ browser }) => {
  const ada = await (await browser.newContext()).newPage()
  const ben = await (await browser.newContext()).newPage()
  const problems: string[] = []
  for (const page of [ada, ben]) page.on('pageerror', (e) => problems.push(e.message))

  await ada.goto('/')
  await createAccount(ada, 'Ada')
  await expect(ada.getByText('Plans are easier with friends.')).toBeVisible()
  await ada.getByRole('link', { name: 'Create a group' }).click()
  await ada.getByLabel('Group name').fill('The usual four')
  await ada.getByRole('button', { name: 'Create group' }).click()
  await ada.getByRole('button', { name: 'Make an invite link' }).click()
  const link = await ada.getByTestId('invite-link').innerText()

  await ben.goto(link)
  await expect(ben.getByRole('heading', { name: 'The usual four' })).toBeVisible()
  await expect(ben.getByText('Ada invited you')).toBeVisible()
  await createAccount(ben, 'Ben')
  await ben.getByRole('button', { name: 'Join group' }).click()
  await expect(ben.getByRole('listitem')).toHaveText([/Ada/, /Ben/])
  await expect(ada.getByRole('listitem')).toHaveText([/Ada/, /Ben/])

  await ada.getByRole('link', { name: 'Group settings' }).click()
  await ada.getByRole('button', { name: 'Remove Ben' }).click()
  await ada.getByRole('button', { name: 'Remove Ben' }).click()
  await expect(ben.getByText('You’re not in this group.')).toBeVisible()
  await ben.goto(link)
  await expect(ben.getByText('This link no longer works.')).toBeVisible()

  await ada.getByRole('button', { name: 'Leave group' }).click()
  await ada.getByRole('button', { name: 'Leave group' }).click()
  await expect(ada.getByText('Plans are easier with friends.')).toBeVisible()
  expect(problems).toEqual([])
})
