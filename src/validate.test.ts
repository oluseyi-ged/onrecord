import { expect, test } from 'vitest'
import { displayNameError, emailError, groupNameError, passwordError } from './validate'
import { isInAppBrowser } from './browser'

test('names are trimmed and capped at 40', () => {
  expect(displayNameError('   ')).not.toBeNull()
  expect(groupNameError('a'.repeat(40))).toBeNull()
  expect(groupNameError('a'.repeat(41))).not.toBeNull()
})

test('email and password', () => {
  expect(emailError('a@b.co')).toBeNull()
  expect(emailError('a@b')).not.toBeNull()
  expect(passwordError('12345')).not.toBeNull()
})

test('in-app browsers are told to open a real browser', () => {
  expect(isInAppBrowser('Mozilla/5.0 (Linux; Android 14; wv) Chrome/120 Mobile')).toBe(true)
  expect(isInAppBrowser('Mozilla/5.0 (iPhone) AppleWebKit Instagram 300.0')).toBe(true)
  expect(isInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Version/18.0 Mobile Safari/604.1')).toBe(false)
  expect(isInAppBrowser('Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari/537.36')).toBe(false)
})
