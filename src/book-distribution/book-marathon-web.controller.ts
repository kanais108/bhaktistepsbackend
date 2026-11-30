import { Controller, Get, Header } from '@nestjs/common';
import { bookMarathonHtml } from './book-marathon.html';
@Controller('book-marathon')
export class BookMarathonWebController {
  @Get()
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Referrer-Policy', 'no-referrer')
  @Header('Content-Security-Policy', "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
  page() { return bookMarathonHtml; }
}
