/** Browsers built into other apps, where Google refuses to sign in. */
export const isInAppBrowser = (userAgent: string): boolean =>
  /; wv\)|FBAN|FBAV|FB_IAB|Instagram|Line\/|Twitter|Snapchat|TikTok|musical_ly|LinkedInApp/.test(userAgent)
