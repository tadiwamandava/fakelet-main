import { test } from '@japa/runner'
import { isBlockedAddress } from '#helpers/network'

/** The address as the fetch code sees it, after the URL parser has had a go. */
const asParsed = (host: string) => new URL(`http://${host}/`).hostname.replace(/^\[|\]$/g, '')

test.group('Blocked addresses', () => {
  test('refuses {$self}')
    .with([
      '127.0.0.1',
      '0.0.0.0',
      '10.1.2.3',
      '172.16.0.1',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '[::1]',
      '[::]',
      '[fd00::1]',
      '[fe80::1]',
      '[::ffff:127.0.0.1]',
      '[::ffff:169.254.169.254]',
      '[::ffff:10.0.0.1]',
      '[64:ff9b::7f00:1]',
    ])
    .run(({ assert }, host) => {
      assert.isTrue(isBlockedAddress(asParsed(host)))
    })

  test('allows {$self}')
    .with(['8.8.8.8', '172.32.0.1', '[2606:4700:4700::1111]', '[::ffff:8.8.8.8]'])
    .run(({ assert }, host) => {
      assert.isFalse(isBlockedAddress(asParsed(host)))
    })
})
