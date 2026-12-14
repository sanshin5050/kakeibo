import { describe, expect, it } from 'vitest';
import { inviteText, inviteUrl, isInAppBrowser, parseJoinParam, shareEmailMessage } from '../../src/ui/invite';

describe('invite helpers', () => {
  it('parseJoinParam accepts only well-formed ids', () => {
    expect(parseJoinParam('?join=abc')).toBeNull();
    expect(parseJoinParam('?join=1AbC_-xyz123')).toBe('1AbC_-xyz123');
    expect(parseJoinParam('?join=<script>')).toBeNull();
    expect(parseJoinParam('')).toBeNull();
    expect(parseJoinParam('?join=' + 'a'.repeat(201))).toBeNull();
  });

  it('inviteUrl builds the link', () => {
    expect(inviteUrl('https://example.com/kakeibo/', 'HID1234567890'))
      .toBe('https://example.com/kakeibo/?join=HID1234567890&openExternalBrowser=1');
  });

  it('inviteText and shareEmailMessage are exact', () => {
    expect(inviteText('田中家', 'a@example.com', 'https://u.example/')).toBe(
      '「田中家」の家計簿に招待しました。\n'
      + '1. このリンクを Safari か Chrome で開いてください（LINE の中では開けません）\n'
      + 'https://u.example/\n'
      + '2. a@example.com の Google アカウントでログイン\n'
      + '3. 「家計に参加する」を押して、出てきたファイルを選ぶ');
    expect(shareEmailMessage('https://u.example/')).toBe(
      '家計簿アプリへの招待です。このファイルは直接開かずに、次のリンクを Safari か Chrome で開いて「家計に参加する」を押してください。 https://u.example/');
  });

  it('isInAppBrowser detects LINE and friends', () => {
    expect(isInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari Line/14.3.0')).toBe(true);
    expect(isInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1')).toBe(false);
    expect(isInAppBrowser('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36')).toBe(false);
  });
});
