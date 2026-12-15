import { createWorker } from 'tesseract.js'

type OcrWorker = Awaited<ReturnType<typeof createWorker>>

export class OcrService {
  private workerPromise: Promise<OcrWorker> | null = null

  private getWorker(): Promise<OcrWorker> {
    this.workerPromise ??= createWorker('eng')
    return this.workerPromise
  }

  public async recognize(imageDataUrl: string): Promise<string> {
    const worker = await this.getWorker()
    const result = await worker.recognize(imageDataUrl)
    return result.data.text.trim()
  }
}
