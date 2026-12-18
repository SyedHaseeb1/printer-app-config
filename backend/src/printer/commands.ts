/**
 * ESC/POS Command Builders - Build thermal printer commands
 */

// ESC/POS command constants
const ESC = 0x1b; // Escape character
const GS = 0x1d; // Group Separator
const LF = 0x0a; // Line Feed

/**
 * Build a beep command
 */
export function buildBeepCommand(duration: number = 100): Buffer {
  // ESC BEL (0x1B 0x07) - Simple beep
  // Some printers use: GS ( A (0x1D 0x28 0x41) for more control
  const command = Buffer.alloc(3);
  command[0] = ESC;
  command[1] = 0x42; // B command for buzzer
  command[2] = duration & 0xff; // Duration in 10ms units
  return command;
}

/**
 * Build a heat (paper heating) command
 * @param temperature Temperature setting (0-255, printer specific)
 * @param printSpeed Print speed (units per second)
 */
export function buildHeatCommand(
  temperature: number = 210,
  printSpeed: number = 50
): Buffer {
  const command = Buffer.alloc(6);
  command[0] = ESC;
  command[1] = 0x37; // Heat setting command
  command[2] = temperature & 0xff;
  command[3] = 0x00; // Time (reserved)
  command[4] = 0x00; // Wait time (reserved)
  command[5] = printSpeed & 0xff;
  return command;
}

/**
 * Build a speed control command
 * @param speed Print speed (0-255, where 0 is fastest)
 */
export function buildSpeedCommand(speed: number = 50): Buffer {
  const command = Buffer.alloc(3);
  command[0] = ESC;
  command[1] = 0x34; // Speed command
  command[2] = speed & 0xff;
  return command;
}

/**
 * Build a cut command (full or partial cut)
 * @param partial If true, partial cut; if false, full cut
 */
export function buildCutCommand(partial: boolean = false): Buffer {
  const command = Buffer.alloc(3);
  command[0] = GS;
  command[1] = 0x56; // Cut command
  command[2] = partial ? 0x01 : 0x00; // 0x00 = full cut, 0x01 = partial cut
  return command;
}

/**
 * Build a feed command (advance paper)
 * @param lines Number of lines to advance (1-255)
 */
export function buildFeedCommand(lines: number = 1): Buffer {
  const normalizedLines = Math.max(1, Math.min(255, Math.floor(lines)));
  const command = Buffer.alloc(3);
  command[0] = ESC;
  command[1] = 0x64; // 'd' command for feed
  command[2] = normalizedLines & 0xff;
  return command;
}

/**
 * Build a test print command
 */
export function buildTestPrintCommand(): Buffer {
  // Print the standard test pattern string with line feeds
  const testText = 'THERMAL PRINTER TEST\n\n';
  const lineFeeds = Buffer.alloc(4);
  lineFeeds[0] = LF;
  lineFeeds[1] = LF;
  lineFeeds[2] = LF;
  lineFeeds[3] = LF;

  const textBuffer = Buffer.from(testText, 'utf-8');
  return Buffer.concat([textBuffer, lineFeeds]);
}

/**
 * Build a reset command (restore to default settings)
 */
export function buildResetCommand(): Buffer {
  // ESC @ - reset command
  const command = Buffer.alloc(2);
  command[0] = ESC;
  command[1] = 0x40; // @ character for reset
  return command;
}

/**
 * Build a status query command
 */
export function buildStatusQueryCommand(): Buffer {
  // GS r - Request Printer Status
  const command = Buffer.alloc(3);
  command[0] = GS;
  command[1] = 0x72; // r command for status
  command[2] = 0x01; // Status type: Real-time paper status
  return command;
}
