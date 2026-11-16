'use client'

export const dynamic = 'force-dynamic'
import { useState } from 'react'
import * as XLSX from 'xlsx'
import { supabase } from '@/lib/supabase'
import { useAuth } from '../components/useAuth'
import Sidebar from '../components/Sidebar'
import { IconUpload, IconCheck, IconSearch, IconDownload, IconPlus, IconX, IconMicroscope, IconSettings, IconReceipt } from '@tabler/icons-react'
import ReceiptModal from '../components/ReceiptModal'
import CompanySettingsModal from '../components/CompanySettingsModal'

export default function Payments() {
  const { user, role, ready, logout } = useAuth('/payments')
  const [bookings, setBookings] = useState<any[]>([])
  const [bankAccounts, setBankAccounts] = useState<any[]>([])
  const [companySettings, setCompanySettings] = useState<any>(null)
  const [showCompanySettings, setShowCompanySettings] = useState(false)
  const [receiptsForBooking, setReceiptsForBooking] = useState<any[]>([])
  const [receiptModal, setReceiptModal] = useState<{ mode: 'create' | 'view', receipt?: any } | null>(null)
  const [selected, setSelected] = useState<any>(null)
  const [showModal, setShowModal] = useState(false)
  const [showSplitModal, setShowSplitModal] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [savingPayment, setSavingPayment] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [form, setForm] = useState({
    amount_received: 0, amountTouched: false, method: 'transfer',
    payment_status: 'ชำระเงินแล้ว', invoice_no: '',
    worker_count: 0, price_per_worker: 0,
    ref_no: '', note: '', bank_account_id: '',
    use_vat: false, vat_mode: 'exclusive',
    use_wht: false,
    credit_used: 0, credit_toggle: false, keep_excess_credit: true,
    credit_used_text: '', credit_deposit_text: '',
  })

  // ===== ตัดชำระหลายจอง =====
  const [splitPayments, setSplitPayments] = useState<any[]>([])
  const [splitSource, setSplitSource] = useState({ method: 'transfer', bank_account_id: '' })
  const [splitSearch, setSplitSearch] = useState('')
  const [splitDateFrom, setSplitDateFrom] = useState('')
  const [splitDateTo, setSplitDateTo] = useState('')
  const [splitTotalReceived, setSplitTotalReceived] = useState<number | ''>('')
  const [splitTotalReceivedText, setSplitTotalReceivedText] = useState('')
  const [splitSlipFile, setSplitSlipFile] = useState<File | null>(null)
  const [splitLoading, setSplitLoading] = useState(false)
  const [splitSaving, setSplitSaving] = useState(false)

  const [slips, setSlips] = useState<any[]>([])
  const [amountReceivedText, setAmountReceivedText] = useState('')

  const getDefaultFrom = () => { const d = new Date(); d.setMonth(d.getMonth()-3); return d.toISOString().slice(0,10) }
  const [search, setSearch] = useState('')
  const [filterDateFrom, setFilterDateFrom] = useState(getDefaultFrom())
  const [filterDateTo, setFilterDateTo] = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [filterMethod, setFilterMethod] = useState('')
  const [filterBookedMin, setFilterBookedMin] = useState('')
  const [filterBookedMax, setFilterBookedMax] = useState('')
  const [filterActualMin, setFilterActualMin] = useState('')
  const [filterActualMax, setFilterActualMax] = useState('')
  const [filterHasActual, setFilterHasActual] = useState('')
  const [filterSlip, setFilterSlip] = useState('')
  const [filterConfidential, setFilterConfidential] = useState('')

  if (ready && !loaded) { fetchBookings(); fetchBankAccounts(); fetchCompanySettings(); setLoaded(true) }

  async function fetchCompanySettings() {
    const { data } = await supabase.from('company_settings').select('*').limit(1).single()
    setCompanySettings(data || null)
  }

  async function fetchReceiptsForBooking(bookingId: string) {
    const { data } = await supabase.from('receipts').select('*').eq('booking_id', bookingId).order('created_at', { ascending: false })
    setReceiptsForBooking(data || [])
  }

  async function fetchBankAccounts() {
    const { data } = await supabase.from('bank_accounts').select('*').eq('is_active', true).order('sort_order', { ascending: true })
    setBankAccounts(data || [])
  }

  const getBankAccountLabel = (acc: any) => acc.account_name ? `${acc.bank_name} - ${acc.account_name}` : acc.bank_name

  async function fetchBookings(dateFrom?: string, dateTo?: string) {
    let all: any[] = []
    let from = 0
    const df = dateFrom ?? filterDateFrom
    const dt = dateTo ?? filterDateTo
    while (true) {
      let q = supabase.from('bookings')
        .select('*, customers(customer_name, type, credit_limit, credit_balance, overpayment_balance), payments(*, bank_accounts(bank_name, account_name)), medical_cases(actual_count), special_exams(*, special_exam_items(*))')
        .order('booking_date', { ascending: false })
      if (df) q = q.gte('booking_date', df)
      if (dt) q = q.lte('booking_date', dt)
      const { data } = await q.range(from, from + 999)
      if (!data || data.length === 0) break
      all = [...all, ...data]
      if (data.length < 1000) break
      from += 1000
    }

    const paymentIds = all.flatMap((b: any) => {
      const p = getP(b)
      return p?.id ? [p.id] : []
    })
    const slipCountMap: any = {}
    if (paymentIds.length > 0) {
      const { data: slipsData } = await supabase
        .from('payment_slips')
        .select('payment_id')
        .in('payment_id', paymentIds)
      slipsData?.forEach((s: any) => {
        slipCountMap[s.payment_id] = (slipCountMap[s.payment_id] || 0) + 1
      })
    }
    all = all.map((b: any) => {
      const p = getP(b)
      const slipCount = p?.id ? (slipCountMap[p.id] || 0) : 0
      return { ...b, _slipCount: slipCount, _hasSlip: slipCount > 0 }
    })

    setBookings(all)
  }

  const getMc = (b: any) => Array.isArray(b.medical_cases) ? b.medical_cases?.[0] : b.medical_cases
  const getP = (b: any) => Array.isArray(b?.payments) ? b.payments?.[0] : b?.payments

  const getSpecialTotal = (b: any) => {
    return (b.special_exams || []).reduce((s: number, e: any) => s + (e.total_amount || 0), 0)
  }

  // ดึงจำนวนคนตรวจพิเศษรวม
  const getSpecialWorkers = (b: any) => {
    return (b.special_exams || []).reduce((s: number, e: any) => s + (e.total_workers || 0), 0)
  }

  // 🔹 ค่าข้าวไฟล์ทบิน — คำนวณจาก ราคา × จำนวนกล่อง เท่านั้น (ไม่คูณ booked_count แล้ว
  // เพราะจำนวนกล่องข้าวไม่จำเป็นต้องเท่ากับจำนวนคนที่จอง)
  const getMealTotal = (b: any) => {
    return (b.meal_price || 0) * (b.meal_count || 0)
  }

  // 🔹 ฐานภาษี VAT = ยอดตรวจปกติ + ยอดตรวจพิเศษ รวมกันก่อน แล้วค่อยคิด VAT 7% ครั้งเดียว
  // (ค่าข้าวไฟล์ทบินไม่เข้าฐาน VAT เลย — บวกเข้าไปหลังคิด VAT แล้ว)
  const getNormalTotalWithVat = (p: any, specialTotal: number = 0) => {
    const workerTotal = (p?.worker_count || 0) * (p?.price_per_worker || 0)
    const combinedBase = workerTotal + specialTotal
    if (!p?.use_vat) return combinedBase
    if (p.vat_mode === 'inclusive') return combinedBase
    return Math.round(combinedBase * 1.07 * 100) / 100
  }

  const getGrandTotal = (b: any) => {
    const p = getP(b)
    const specialTotal = getSpecialTotal(b)
    const normalWithVat = getNormalTotalWithVat(p, specialTotal)
    const mealTotal = getMealTotal(b)
    return Math.round((normalWithVat + mealTotal) * 100) / 100
  }

  const fetchSlips = async (paymentId: string) => {
    const { data } = await supabase.from('payment_slips').select('*').eq('payment_id', paymentId).order('created_at', { ascending: false })
    setSlips(data || [])
  }

  const handleOpenModal = (booking: any) => {
    setSelected(booking)
    const p = getP(booking)
    const mc = getMc(booking)
    const actualCount = mc?.actual_count || booking.booked_count || 0
    setForm({
      amount_received: p?.amount_received ?? 0,
      amountTouched: p?.id ? true : false,
      method: p?.method || 'transfer',
      payment_status: p?.payment_status || 'ยังไม่ชำระ',
      invoice_no: p?.invoice_no || '',
      worker_count: (mc?.actual_count && mc.actual_count > 0) ? mc.actual_count : (p?.worker_count || actualCount),
      price_per_worker: p?.price_per_worker || 0,
      ref_no: p?.ref_no || '',
      note: p?.note || '',
      bank_account_id: p?.bank_account_id || '',
      use_vat: p?.use_vat || false,
      vat_mode: p?.vat_mode || 'exclusive',
      use_wht: p?.use_wht || false,
      credit_used: p?.credit_used || 0,
      credit_toggle: (p?.credit_used || 0) > 0,
      // จองที่บันทึกไปแล้ว: ติ๊กตามที่เคยเก็บไว้จริง (ไม่ใช่ติ๊กใหม่ทุกครั้งที่เปิด)
      keep_excess_credit: p?.id ? (p?.credit_deposited || 0) > 0 : true,
      credit_used_text: (p?.credit_used || 0) > 0 ? String(p.credit_used) : '',
      credit_deposit_text: (p?.credit_deposited || 0) > 0 ? String(p.credit_deposited) : '',
    })
    setAmountReceivedText(p?.id ? String(p?.amount_received ?? 0) : '')
    if (p?.id) fetchSlips(p.id)
    else setSlips([])
    fetchReceiptsForBooking(booking.id)
    setShowModal(true)
  }

  const normalTotal = form.worker_count * form.price_per_worker
  const specialAmountSelected = selected ? getSpecialTotal(selected) : 0
  const mealAmountSelected = selected ? getMealTotal(selected) : 0
  // 🔹 ฐานภาษี VAT/WHT = ยอดตรวจปกติ + ยอดตรวจพิเศษ รวมกันก่อน (ค่าข้าวไม่เข้าฐานภาษีเลย)
  const combinedBase = normalTotal + specialAmountSelected
  const vatBase = form.use_vat
    ? (form.vat_mode === 'inclusive' ? combinedBase / 1.07 : combinedBase)
    : combinedBase
  const vatAmount = form.use_vat
    ? (form.vat_mode === 'inclusive' ? combinedBase - vatBase : combinedBase * 0.07)
    : 0
  const combinedTotalWithVat = form.use_vat
    ? (form.vat_mode === 'inclusive' ? combinedBase : combinedBase + vatAmount)
    : combinedBase
  const grandTotalSelected = combinedTotalWithVat + mealAmountSelected

  const whtAmount = form.use_wht ? Math.round(vatBase * 0.03 * 100) / 100 : 0

  const selectedPayment = getP(selected)
  const prevCreditUsed = selectedPayment?.credit_used || 0
  const prevCreditDeposited = selectedPayment?.credit_deposited || 0
  const creditAvailableRaw = selected?.customers?.overpayment_balance || 0
  const maxUsableCredit = Math.max(0, Math.min(creditAvailableRaw + prevCreditUsed, grandTotalSelected))
  const creditUsed = form.credit_toggle ? Math.min(form.credit_used || 0, maxUsableCredit) : 0
  const netDue = Math.max(Math.round((grandTotalSelected - creditUsed - whtAmount) * 100) / 100, 0)
  const actualReceived = form.amountTouched ? form.amount_received : netDue
  const excess = form.amountTouched ? Math.max(Math.round((actualReceived - netDue) * 100) / 100, 0) : 0
  // ช่องจำนวนเครดิตที่เก็บ: ว่าง = เก็บส่วนเกินทั้งหมด, กรอกน้อยกว่าได้ แต่ไม่เกินส่วนเกิน
  const creditDepositInput = form.credit_deposit_text === '' ? excess : Number(form.credit_deposit_text) || 0
  const creditDeposited = (excess > 0 && form.keep_excess_credit)
    ? Math.round(Math.max(0, Math.min(creditDepositInput, excess)) * 100) / 100
    : 0
  const creditUsedDelta = Math.round((creditUsed - prevCreditUsed) * 100) / 100
  const creditDepositedDelta = Math.round((creditDeposited - prevCreditDeposited) * 100) / 100
  const balanceDelta = Math.round((creditDepositedDelta - creditUsedDelta) * 100) / 100
  // ถ้ายกเลิก/ลดเครดิตที่เคยเก็บไว้ แต่เครดิตนั้นถูกนำไปใช้กับจองอื่นแล้ว ยอดคงเหลือจะติดลบ
  const creditBalanceAfter = Math.round((creditAvailableRaw + balanceDelta) * 100) / 100
  const creditWouldGoNegative = creditBalanceAfter < 0

  const parseDecimalText = (raw: string) => {
    let v = raw.replace(/[^\d.]/g, '')
    const firstDot = v.indexOf('.')
    if (firstDot !== -1) v = v.slice(0, firstDot + 1) + v.slice(firstDot + 1).replace(/\./g, '')
    return v
  }

  const handleSave = async () => {
    if (savingPayment) return
    if (creditWouldGoNegative) {
      alert(`ลดเครดิตที่เก็บไว้ไม่ได้: เครดิตส่วนนี้ถูกนำไปหักกับจองอื่นแล้ว (คงเหลือตอนนี้ ฿${creditAvailableRaw.toLocaleString()})\nให้ยกเลิก "ใช้เครดิต" ที่จองนั้นก่อน แล้วค่อยกลับมาแก้จองนี้`)
      return
    }
    setSavingPayment(true)
    const p = getP(selected)
    const payload = {
      amount_received: actualReceived,
      method: form.method,
      payment_status: form.payment_status,
      invoice_no: form.invoice_no,
      worker_count: form.worker_count,
      price_per_worker: form.price_per_worker,
      total_amount: grandTotalSelected,
      ref_no: form.ref_no,
      note: form.note,
      bank_account_id: form.method === 'transfer' ? (form.bank_account_id || null) : null,
      use_vat: form.use_vat,
      vat_mode: form.vat_mode,
      use_wht: form.use_wht,
      wht_amount: whtAmount,
      credit_used: creditUsed,
      credit_deposited: creditDeposited,
      paid_at: form.payment_status === 'ชำระเงินแล้ว' ? new Date().toISOString() : null,
    }
    let paymentId = p?.id
    let savedPayment: any = null
    if (p?.id) {
      const { data, error } = await supabase.from('payments').update(payload).eq('id', p.id).select().single()
      if (error) { alert(`บันทึกการชำระเงินไม่สำเร็จ: ${error.message}`); setSavingPayment(false); return }
      savedPayment = data
    } else {
      const { data, error } = await supabase.from('payments').insert([{ ...payload, booking_id: selected.id, customer_id: selected.customer_id }]).select().single()
      if (error) { alert(`บันทึกการชำระเงินไม่สำเร็จ: ${error.message}`); setSavingPayment(false); return }
      savedPayment = data
      paymentId = data?.id
    }
    // 🔹 ซิงก์ selected ให้มี payment ล่าสุดทันที — ถ้าไม่ทำ getP(selected) จะยังว่างอยู่
    // และการแนบสลิป/กดปุ่มใบเสร็จหลังจากนี้ในโมดัลเดียวกันจะเข้าใจผิดว่ายังไม่มี payment
    // (สร้าง payment ซ้ำซ้อน หรือปุ่มใบเสร็จค้างเป็น disabled)
    if (savedPayment) setSelected((prev: any) => prev ? { ...prev, payments: [savedPayment] } : prev)

    if (balanceDelta !== 0 && selected.customer_id) {
      await supabase.rpc('adjust_customer_credit', { p_customer_id: selected.customer_id, p_delta: balanceDelta })
    }
    if (creditUsedDelta !== 0 && paymentId) {
      await supabase.from('customer_credit_ledger').insert([{
        customer_id: selected.customer_id, booking_id: selected.id, payment_id: paymentId,
        type: creditUsedDelta > 0 ? 'use' : 'deposit',
        amount: Math.abs(creditUsedDelta),
        note: creditUsedDelta > 0 ? 'นำเครดิตไปหักยอดจองนี้' : 'ยกเลิก/ลดยอดที่เคยหักเครดิตไว้กับจองนี้',
      }])
    }
    if (creditDepositedDelta !== 0 && paymentId) {
      await supabase.from('customer_credit_ledger').insert([{
        customer_id: selected.customer_id, booking_id: selected.id, payment_id: paymentId,
        type: creditDepositedDelta > 0 ? 'deposit' : 'use',
        amount: Math.abs(creditDepositedDelta),
        note: creditDepositedDelta > 0 ? 'รับชำระเกินจากจองนี้ เก็บไว้เป็นเครดิต' : 'ยกเลิก/ลดยอดเครดิตที่เคยเก็บไว้จากจองนี้',
      }])
    }

    if (paymentId) fetchSlips(paymentId)
    fetchBookings()
    setSavingPayment(false)
  }

  const uploadFileToGCS = async (file: File, folder: string): Promise<{ url: string, fileName: string } | null> => {
    try {
      const res = await fetch('/api/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName: file.name, folder, contentType: file.type || 'application/octet-stream' }),
      })
      if (!res.ok) return null
      const { uploadUrl, publicUrl, fileName } = await res.json()

      const uploadRes = await fetch(uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
        body: file,
      })
      if (!uploadRes.ok) return null

      return { url: publicUrl, fileName }
    } catch (err) {
      return null
    }
  }

  const handleUploadSlip = async (e: any) => {
    const files: File[] = Array.from(e.target.files || [])
    if (files.length === 0) return
    setUploading(true)

    let paymentId = getP(selected)?.id
    if (!paymentId) {
      const { data: inserted, error } = await supabase
        .from('payments')
        .insert([{ booking_id: selected.id, customer_id: selected.customer_id, payment_status: 'ยังไม่ชำระ' }])
        .select().single()
      // 🔹 เดิมไม่เช็ค error เลย ถ้า insert ล้มเหลว paymentId จะเป็น undefined
      // แล้วขั้นตอนถัดไปทั้งหมดจะเงียบล้มเหลวตาม — ผู้ใช้กดแนบไฟล์แล้วดูเหมือนไม่มีอะไรเกิดขึ้น
      if (error || !inserted) {
        alert(`สร้างรายการชำระเงินไม่สำเร็จ: ${error?.message || 'ไม่ทราบสาเหตุ'}\nลองกด "บันทึกการชำระเงิน" ก่อน แล้วค่อยแนบสลิปอีกครั้ง`)
        setUploading(false)
        e.target.value = ''
        return
      }
      paymentId = inserted.id
      // 🔹 ซิงก์ selected ทันที กัน attach รอบถัดไปเข้าใจผิดว่ายังไม่มี payment แล้วสร้างซ้ำ
      setSelected((prev: any) => prev ? { ...prev, payments: [inserted] } : prev)
    }

    let failedCount = 0
    for (const file of files) {
      const uploaded = await uploadFileToGCS(file, 'payment_slips')
      if (uploaded) {
        const { error } = await supabase.from('payment_slips').insert([{ payment_id: paymentId, file_name: uploaded.fileName, storage_url: uploaded.url }])
        if (error) failedCount++
      } else {
        failedCount++
      }
    }
    await supabase.from('payments').update({ is_verified: true }).eq('id', paymentId)
    if (paymentId) fetchSlips(paymentId)
    fetchBookings()
    setUploading(false)
    e.target.value = '' // เคลียร์ค่า input ไว้ เผื่อผู้ใช้ต้องเลือกไฟล์ชื่อเดิมซ้ำ ไม่งั้น onChange จะไม่ยิงอีกรอบ
    if (failedCount > 0) alert(`แนบไฟล์ไม่สำเร็จ ${failedCount} ไฟล์ กรุณาลองใหม่อีกครั้ง`)
  }

  const handleDeleteSlip = async (slipId: string) => {
    await supabase.from('payment_slips').delete().eq('id', slipId)
    const paymentId = getP(selected)?.id
    if (paymentId) fetchSlips(paymentId)
  }

  const openSplitModal = async () => {
    setSplitLoading(true)
    let all: any[] = []
    let from = 0
    while (true) {
      const { data } = await supabase.from('bookings')
        .select('id, case_number, booking_date, customer_id, meal_price, meal_count, booked_count, customers(customer_name), payments(id, payment_status, worker_count, price_per_worker, use_vat, vat_mode), special_exams(*, special_exam_items(*))')
        .order('booking_date', { ascending: false })
        .range(from, from + 999)
      if (!data || data.length === 0) break
      all = [...all, ...data]
      if (data.length < 1000) break
      from += 1000
    }
    const unpaidBookings = all.filter((b: any) => {
      const p = getP(b)
      return !p || p.payment_status !== 'ชำระเงินแล้ว'
    })
    setSplitPayments(unpaidBookings.map((b: any) => ({
      booking_id: b.id,
      customer_id: b.customer_id,
      existing_payment_id: getP(b)?.id || null,
      case_number: b.case_number,
      customer_name: b.customers?.customer_name,
      booking_date: b.booking_date,
      grand_total: getGrandTotal(b),
      amount: 0,
      selected: false,
    })))
    setSplitSource({ method: 'transfer', bank_account_id: '' })
    setSplitSearch(''); setSplitDateFrom(''); setSplitDateTo('')
    setSplitTotalReceived(''); setSplitTotalReceivedText(''); setSplitSlipFile(null)
    setSplitLoading(false)
    setShowSplitModal(true)
  }

  const updateSplitItem = (bookingId: string, patch: any) => {
    setSplitPayments(prev => prev.map(sp => sp.booking_id === bookingId ? { ...sp, ...patch } : sp))
  }

  const filteredSplitPayments = splitPayments.filter((sp) => {
    if (splitSearch && !(sp.customer_name || '').includes(splitSearch) && !(sp.case_number || '').includes(splitSearch)) return false
    if (splitDateFrom && sp.booking_date < splitDateFrom) return false
    if (splitDateTo && sp.booking_date > splitDateTo) return false
    return true
  })

  const autoDistributeSplit = () => {
    let remaining = Number(splitTotalReceived) || 0
    setSplitPayments(prev => prev.map(sp => {
      if (!sp.selected) return { ...sp, amount: 0 }
      const due = sp.grand_total > 0 ? sp.grand_total : 0
      const cut = Math.max(0, Math.min(remaining, due))
      remaining = Math.round((remaining - cut) * 100) / 100
      return { ...sp, amount: cut }
    }))
  }

  const handleSplitSave = async () => {
    const selectedItems = splitPayments.filter(s => s.selected && s.amount > 0)
    if (selectedItems.length === 0) return
    setSplitSaving(true)

    let slipUrl: string | null = null
    let slipFileName: string | null = null
    if (splitSlipFile) {
      const uploaded = await uploadFileToGCS(splitSlipFile, 'payment_slips')
      if (uploaded) {
        slipUrl = uploaded.url
        slipFileName = uploaded.fileName
      }
    }

    for (const item of selectedItems) {
      const payload = {
        booking_id: item.booking_id,
        customer_id: item.customer_id,
        amount_received: item.amount,
        method: splitSource.method,
        bank_account_id: splitSource.method === 'transfer' ? (splitSource.bank_account_id || null) : null,
        payment_status: 'ชำระเงินแล้ว',
        paid_at: new Date().toISOString(),
        is_verified: !!slipUrl,
      }
      let paymentId = item.existing_payment_id
      if (paymentId) {
        await supabase.from('payments').update(payload).eq('id', paymentId)
      } else {
        const { data: inserted } = await supabase.from('payments').insert([payload]).select().single()
        paymentId = inserted?.id
      }
      if (slipUrl && paymentId) {
        await supabase.from('payment_slips').insert([{ payment_id: paymentId, file_name: slipFileName, storage_url: slipUrl }])
      }
    }
    fetchBookings()
    setShowSplitModal(false)
    setSplitSaving(false)
  }

  const splitTotal = splitPayments.filter(s => s.selected).reduce((sum, s) => sum + (Number(s.amount) || 0), 0)
  const splitUnallocated = Math.round(((Number(splitTotalReceived) || 0) - splitTotal) * 100) / 100

  const getPaymentStatus = (booking: any) => {
    const p = getP(booking)
    if (!p) return { label: 'ยังไม่ชำระ', color: 'bg-gray-100 text-gray-500' }
    const map: any = {
      'ชำระเงินแล้ว': 'bg-green-100 text-green-700',
      'ยังไม่ชำระ': 'bg-gray-100 text-gray-500',
      'ค้างชำระ': 'bg-red-100 text-red-600',
      'เครดิต': 'bg-amber-100 text-amber-600',
    }
    return { label: p.payment_status, color: map[p.payment_status] || 'bg-gray-100 text-gray-500' }
  }

  const filtered = bookings.filter(b => {
    const p = getP(b)
    const mc = getMc(b)
    const status = getPaymentStatus(b)
    if (search && !b.customers?.customer_name?.includes(search) && !b.case_number?.includes(search)) return false
    if (filterDateFrom && b.booking_date < filterDateFrom) return false
    if (filterDateTo && b.booking_date > filterDateTo) return false
    if (filterStatus && status.label !== filterStatus) return false
    if (filterMethod && p?.method !== filterMethod) return false
    if (filterBookedMin && b.booked_count < Number(filterBookedMin)) return false
    if (filterBookedMax && b.booked_count > Number(filterBookedMax)) return false
    if (filterActualMin && (mc?.actual_count ?? -1) < Number(filterActualMin)) return false
    if (filterActualMax && (mc?.actual_count ?? 99999) > Number(filterActualMax)) return false
    if (filterHasActual === 'มี' && !(mc?.actual_count > 0)) return false
    if (filterHasActual === 'ไม่มี' && mc?.actual_count > 0) return false
    if (filterSlip === 'มี' && !b._hasSlip) return false
    if (filterSlip === 'ไม่มี' && b._hasSlip) return false
    if (filterConfidential === 'ลับ' && !b.is_confidential) return false
    if (filterConfidential === 'ปกติ' && b.is_confidential) return false
    return true
  })

  const exportExcel = () => {
    const rows = filtered.map(b => {
      const p = getP(b)
      const mc = getMc(b)
      const specialAmt = getSpecialTotal(b)
      const specialWorkers = getSpecialWorkers(b)
      const mealAmt = getMealTotal(b)
      const grandTotal = getGrandTotal(b)
      return {
        'เลขจอง': b.case_number,
        'ประเภทงาน': b.is_confidential ? 'งานลับ' : 'ปกติ',
        'ลูกค้า': b.customers?.customer_name,
        'วันที่': b.booking_date,
        'จำนวนแรงงาน': p?.worker_count || mc?.actual_count || 0,
        'ราคา/คน': p?.price_per_worker || 0,
        'ยอดปกติ': (p?.worker_count || 0) * (p?.price_per_worker || 0),
        'จำนวนตรวจพิเศษ (คน)': specialWorkers,
        'ยอดตรวจพิเศษ': specialAmt,
        'ค่าข้าวไฟล์ทบิน': mealAmt,
        'ยอดรวม': grandTotal,
        'หัก ณ ที่จ่าย 3%': p?.wht_amount || 0,
        'ยอดรับ': p?.amount_received || 0,
        'วิธีชำระ': p?.method || '',
        'บัญชีธนาคาร': p?.bank_accounts ? getBankAccountLabel(p.bank_accounts) : '',
        'เครดิตที่ใช้หัก': p?.credit_used || 0,
        'เครดิตที่เก็บไว้(เกินมา)': p?.credit_deposited || 0,
        'เครดิตคงเหลือลูกค้า': b.customers?.overpayment_balance || 0,
        'แนบสลิป': b._hasSlip ? `มี (${b._slipCount} ไฟล์)` : 'ยังไม่แนบ',
        'สถานะ': getPaymentStatus(b).label,
      }
    })
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Payments')
    XLSX.writeFile(wb, `payments_${new Date().toISOString().slice(0,10)}.xlsx`)
  }

  const clearFilters = () => {
    setSearch(''); setFilterDateFrom(getDefaultFrom()); setFilterDateTo(''); setFilterStatus(''); setFilterMethod('')
    setFilterBookedMin(''); setFilterBookedMax('')
    setFilterActualMin(''); setFilterActualMax(''); setFilterHasActual(''); setFilterSlip(''); setFilterConfidential('')
    fetchBookings(getDefaultFrom(), '')
  }

  if (!ready) return <div className="min-h-screen bg-[#F6F7FB] flex items-center justify-center text-sm text-gray-400">กำลังโหลด...</div>

  return (
    <div className="flex min-h-screen bg-[#F6F7FB]">
      <Sidebar user={user} role={role} currentPath="/payments" onLogout={logout} />
      <div className="flex-1 ml-56 p-6">

        <div className="flex justify-between items-center mb-6">
          <div>
            <p className="text-base font-semibold text-gray-800">การเงิน</p>
            <p className="text-xs text-gray-400 mt-0.5">สถานะการชำระเงินทั้งหมด</p>
          </div>
          <div className="flex gap-2">
            <button onClick={() => setShowCompanySettings(true)} className="border border-gray-200 bg-white text-gray-600 px-4 py-2 rounded-lg text-sm hover:bg-gray-50 flex items-center gap-2 transition-colors">
              <IconSettings size={15}/> ตั้งค่าบริษัท
            </button>
            <button onClick={exportExcel} className="border border-gray-200 bg-white text-gray-600 px-4 py-2 rounded-lg text-sm hover:bg-gray-50 flex items-center gap-2 transition-colors">
              <IconDownload size={15}/> Export
            </button>
            <button onClick={openSplitModal} className="border border-[#4338CA] text-[#4338CA] px-4 py-2 rounded-lg text-sm hover:bg-blue-50 flex items-center gap-2 transition-colors">
              <IconPlus size={15}/> ตัดชำระหลายจอง
            </button>
          </div>
        </div>

        <div className="bg-white border border-gray-100 rounded-xl p-4 mb-4 shadow-sm">
          <div className="flex gap-2 mb-3">
            <div className="relative flex-1">
              <IconSearch size={15} className="absolute left-3 top-2.5 text-gray-400"/>
              <input type="text" placeholder="ค้นหาลูกค้า หรือเลขจอง..."
                value={search} onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && fetchBookings()}
                className="w-full pl-9 pr-4 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]"/>
            </div>
            <button onClick={() => fetchBookings()}
              className="bg-[#4338CA] text-white px-4 py-2 rounded-lg text-sm hover:bg-[#312E81] transition-colors flex-shrink-0">
              ค้นหา
            </button>
          </div>
          <div className="grid grid-cols-4 gap-3 mb-3">
            <div>
              <label className="text-xs text-gray-400 mb-1 block">วันที่เริ่ม</label>
              <input type="date" value={filterDateFrom} onChange={(e) => setFilterDateFrom(e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]"/>
            </div>
            <div>
              <label className="text-xs text-gray-400 mb-1 block">วันที่สิ้นสุด</label>
              <input type="date" value={filterDateTo} onChange={(e) => setFilterDateTo(e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]"/>
            </div>
            <div>
              <label className="text-xs text-gray-400 mb-1 block">สถานะ</label>
              <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]">
                <option value="">ทั้งหมด</option>
                <option>ชำระเงินแล้ว</option><option>ยังไม่ชำระ</option>
                <option>ค้างชำระ</option><option>เครดิต</option>
              </select>
            </div>
            <div>
              <label className="text-xs text-gray-400 mb-1 block">วิธีชำระ</label>
              <select value={filterMethod} onChange={(e) => setFilterMethod(e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]">
                <option value="">ทั้งหมด</option>
                <option value="transfer">โอนเงิน</option>
                <option value="cash">เงินสด</option>
                <option value="credit">เครดิต</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3 pt-3 border-t border-gray-50">
            <div>
              <label className="text-xs text-gray-400 mb-1 block">จำนวนจอง (min)</label>
              <input type="number" value={filterBookedMin} onChange={(e) => setFilterBookedMin(e.target.value)}
                placeholder="0" className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]"/>
            </div>
            <div>
              <label className="text-xs text-gray-400 mb-1 block">จำนวนจอง (max)</label>
              <input type="number" value={filterBookedMax} onChange={(e) => setFilterBookedMax(e.target.value)}
                placeholder="9999" className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]"/>
            </div>
            <div>
              <label className="text-xs text-gray-400 mb-1 block">จำนวนตรวจจริง</label>
              <select value={filterHasActual} onChange={(e) => setFilterHasActual(e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]">
                <option value="">ทั้งหมด</option>
                <option value="มี">มีแล้ว</option>
                <option value="ไม่มี">ยังไม่มี</option>
              </select>
            </div>
            <div>
              <label className="text-xs text-gray-400 mb-1 block">ตรวจจริง (min)</label>
              <input type="number" value={filterActualMin} onChange={(e) => setFilterActualMin(e.target.value)}
                placeholder="0" className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]"/>
            </div>
            <div>
              <label className="text-xs text-gray-400 mb-1 block">ตรวจจริง (max)</label>
              <input type="number" value={filterActualMax} onChange={(e) => setFilterActualMax(e.target.value)}
                placeholder="9999" className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]"/>
            </div>
            <div>
              <label className="text-xs text-gray-400 mb-1 block">สลิป</label>
              <select value={filterSlip} onChange={(e) => setFilterSlip(e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]">
                <option value="">ทั้งหมด</option>
                <option value="มี">แนบสลิปแล้ว</option>
                <option value="ไม่มี">ยังไม่แนบสลิป</option>
              </select>
            </div>
            <div>
              <label className="text-xs text-gray-400 mb-1 block">ประเภทงาน</label>
              <select value={filterConfidential} onChange={(e) => setFilterConfidential(e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]">
                <option value="">ทั้งหมด</option>
                <option value="ลับ">🔒 งานลับเท่านั้น</option>
                <option value="ปกติ">งานปกติ (ไม่รวมงานลับ)</option>
              </select>
            </div>
          </div>
          <div className="flex justify-between items-center mt-3 pt-2 border-t border-gray-50">
            <p className="text-xs text-gray-400">พบ <span className="font-semibold text-gray-600">{filtered.length}</span> รายการ</p>
            <button onClick={clearFilters} className="text-xs text-[#4338CA] hover:underline">ล้างตัวกรอง</button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 mb-4">
          <div className="bg-white border border-gray-100 rounded-xl p-3 shadow-sm flex justify-between items-center">
            <span className="text-sm text-gray-600">📎 แนบสลิปแล้ว</span>
            <span className="text-lg font-bold text-green-600">{filtered.filter(b => b._hasSlip).length} รายการ</span>
          </div>
          <div className="bg-white border border-gray-100 rounded-xl p-3 shadow-sm flex justify-between items-center">
            <span className="text-sm text-gray-600">⚠️ ยังไม่แนบสลิป</span>
            <span className="text-lg font-bold text-amber-500">{filtered.filter(b => !b._hasSlip).length} รายการ</span>
          </div>
        </div>

        <div className="bg-white border border-gray-100 rounded-xl overflow-hidden shadow-sm">
          <div className="grid grid-cols-11 gap-2 px-5 py-3 bg-gray-50 text-xs font-semibold text-gray-500 border-b border-gray-100">
            <span>เลขจอง</span><span>ลูกค้า</span><span>วันที่</span>
            <span>แรงงาน</span><span>ราคา/คน</span><span>ยอดปกติ</span>
            <span>พิเศษ/ข้าว/รวม</span><span>รับชำระจริง</span><span>สถานะ</span><span>สลิป</span><span></span>
          </div>
          {filtered.length === 0 ? (
            <div className="p-12 text-center">
              <p className="text-gray-300 text-4xl mb-2">💰</p>
              <p className="text-sm text-gray-400">ไม่พบรายการ</p>
            </div>
          ) : filtered.map((b) => {
            const status = getPaymentStatus(b)
            const p = getP(b)
            const mc = getMc(b)
            const workerCount = p?.worker_count || mc?.actual_count || b.booked_count || 0
            const normalAmt = (p?.worker_count || 0) * (p?.price_per_worker || 0)
            const specialAmt = getSpecialTotal(b)
            const specialWorkers = getSpecialWorkers(b)
            const mealAmt = getMealTotal(b)
            const grandTotal = getGrandTotal(b)
            return (
              <div key={b.id} className="grid grid-cols-11 gap-2 px-5 py-3.5 border-b border-gray-50 text-sm hover:bg-blue-50/30 transition-colors items-center">
                <span className="text-xs text-gray-400 font-mono">
                  {b.case_number}
                  {b.is_confidential && <span className="block w-fit mt-0.5 text-[10px] bg-gray-900 text-white px-1.5 py-0.5 rounded font-semibold font-sans" title="งานลับ — ทีมแพทย์ไม่เห็น">🔒 ลับ</span>}
                </span>
                <div>
                  <p className="font-medium text-gray-800 text-xs">{b.customers?.customer_name}</p>
                  {b.customers?.type === 'credit' && <p className="text-xs text-amber-500">เครดิต</p>}
                  {b.customers?.overpayment_balance > 0 && (
                    <span className="text-xs bg-emerald-50 text-emerald-600 px-1.5 py-0.5 rounded-md font-medium inline-block mt-0.5">
                      มีเครดิต ฿{b.customers.overpayment_balance.toLocaleString(undefined, {minimumFractionDigits: 0, maximumFractionDigits: 2})}
                    </span>
                  )}
                </div>
                <span className="text-gray-500 text-xs">{b.booking_date}</span>
                <span className="text-gray-700 text-xs">{workerCount > 0 ? `${workerCount} คน` : '-'}</span>
                <span className="text-gray-700 text-xs">{p?.price_per_worker > 0 ? `฿${p.price_per_worker}` : '-'}</span>
                <span className="text-gray-700 text-xs">{normalAmt > 0 ? `฿${normalAmt.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}` : '-'}</span>
                <div>
                  {specialAmt > 0 ? (
                    <span className="text-xs bg-purple-50 text-purple-600 px-1.5 py-0.5 rounded-md font-medium flex items-center gap-0.5 w-fit">
                      <IconMicroscope size={10}/>{specialWorkers > 0 ? `${specialWorkers}คน ` : ''}฿{specialAmt.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                    </span>
                  ) : null}
                  {mealAmt > 0 && (
                    <span className="text-xs bg-sky-50 text-sky-600 px-1.5 py-0.5 rounded-md font-medium inline-block mt-0.5">
                      ✈️ ค่าข้าว ฿{mealAmt.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                    </span>
                  )}
                  {specialAmt === 0 && mealAmt === 0 && <span className="text-xs text-gray-300">-</span>}
                  {p?.use_vat && <span className="text-xs text-sky-500 mt-0.5 block">รวม VAT (ปกติ+พิเศษ)</span>}
                  {p?.use_wht && <span className="text-xs text-rose-500 mt-0.5 block">หัก ณ ที่จ่าย 3%</span>}
                  {grandTotal > 0 && <p className="text-xs font-bold text-gray-800 mt-0.5">รวม ฿{grandTotal.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}</p>}
                </div>
                <div>
                  {p?.amount_received > 0 ? (
                    <p className="text-xs font-semibold text-emerald-600">฿{p.amount_received.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}</p>
                  ) : <span className="text-xs text-gray-300">-</span>}
                  {p?.method === 'transfer' && p?.bank_accounts && (
                    <p className="text-xs text-gray-400 mt-0.5">{getBankAccountLabel(p.bank_accounts)}</p>
                  )}
                  {p?.credit_used > 0 && (
                    <p className="text-xs text-emerald-500 mt-0.5">ใช้เครดิต ฿{p.credit_used.toLocaleString()}</p>
                  )}
                  {p?.credit_deposited > 0 && (
                    <p className="text-xs text-sky-500 mt-0.5">เก็บเป็นเครดิต ฿{p.credit_deposited.toLocaleString()}</p>
                  )}
                  {p?.wht_amount > 0 && (
                    <p className="text-xs text-rose-500 mt-0.5">หัก ณ ที่จ่าย ฿{p.wht_amount.toLocaleString()}</p>
                  )}
                </div>
                <span><span className={`text-xs px-2 py-0.5 rounded-full font-medium ${status.color}`}>{status.label}</span></span>
                <span>
                  {b._hasSlip ? (
                    <span className="text-xs text-green-600 font-medium">📎 {b._slipCount}</span>
                  ) : (
                    <span className="text-xs text-amber-500 font-medium">⚠️ ยังไม่แนบ</span>
                  )}
                </span>
                <button onClick={() => handleOpenModal(b)} className="text-xs text-[#4338CA] hover:underline text-right font-medium">บันทึก</button>
              </div>
            )
          })}
        </div>
      </div>

      {showModal && selected && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b border-gray-100">
              <p className="text-base font-semibold text-gray-800">{selected.customers?.customer_name}</p>
              <p className="text-xs text-gray-400 mt-0.5">{selected.case_number} · {selected.booking_date}</p>
            </div>
            <div className="p-6 space-y-4">
              {selected.customers?.type === 'credit' && (
                <div className="bg-amber-50 border border-amber-100 rounded-xl p-3">
                  <p className="text-xs text-amber-700 font-semibold">ลูกค้าเครดิต</p>
                  <p className="text-xs text-amber-600 mt-0.5">วงเงิน: ฿{selected.customers.credit_limit?.toLocaleString()} | ค้างอยู่: ฿{selected.customers.credit_balance?.toLocaleString()}</p>
                </div>
              )}
              {(creditAvailableRaw > 0 || prevCreditUsed > 0) && (
                <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4">
                  <p className="text-xs font-semibold text-emerald-700">💚 ลูกค้ามียอดเครดิตค้างอยู่ (จากการโอนเกินครั้งก่อน)</p>
                  <p className="text-lg font-bold text-emerald-700 mt-0.5">฿{creditAvailableRaw.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}</p>
                  {prevCreditUsed > 0 && (
                    <p className="text-xs text-emerald-600 mt-0.5">จองนี้ใช้เครดิตไปแล้ว ฿{prevCreditUsed.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})} — เอาติ๊กออกเพื่อยกเลิก (คืนเครดิตให้ลูกค้า) หรือแก้จำนวนด้านล่าง</p>
                  )}
                  <label className="flex items-center gap-2 cursor-pointer mt-2.5">
                    <input type="checkbox" checked={form.credit_toggle}
                      onChange={(e) => {
                        const amt = e.target.checked ? Math.max(0, Math.min(creditAvailableRaw + prevCreditUsed, grandTotalSelected)) : 0
                        setForm({ ...form, credit_toggle: e.target.checked, credit_used: amt, credit_used_text: amt > 0 ? String(amt) : '' })
                      }}
                      className="rounded border-gray-300"/>
                    <span className="text-xs font-medium text-gray-700">ใช้เครดิตนี้หักยอดจองนี้</span>
                  </label>
                  {form.credit_toggle && maxUsableCredit === 0 && (
                    <p className="text-xs text-amber-600 mt-1">⚠️ ยอดรวมยังเป็น 0 บาท กรุณากรอก "ราคา/คน" ก่อน ถึงจะหักเครดิตได้</p>
                  )}
                  {form.credit_toggle && (
                    <div className="mt-2">
                      <label className="text-xs text-gray-600 mb-1 block">จำนวนเงินที่จะหัก (บาท)</label>
                      <input type="text" inputMode="decimal" value={form.credit_used_text}
                        onChange={(e) => {
                          let t = parseDecimalText(e.target.value)
                          let v = t === '' || t === '.' ? 0 : Number(t)
                          if (v > maxUsableCredit) { v = maxUsableCredit; t = String(maxUsableCredit) }
                          setForm({...form, credit_used: Math.max(0, v), credit_used_text: t})
                        }}
                        className="w-full border border-emerald-300 bg-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400"/>
                      <p className="text-xs text-gray-400 mt-1">หักได้สูงสุด ฿{maxUsableCredit.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}</p>
                    </div>
                  )}
                </div>
              )}
              <div className="bg-blue-50 border border-blue-100 rounded-xl p-4">
                <p className="text-xs font-semibold text-blue-700 mb-3">💰 คำนวณยอดเงิน</p>
                <div className="grid grid-cols-2 gap-3 mb-3">
                  <div>
                    <label className="text-xs text-gray-600 mb-1 block">จำนวนแรงงาน (คน)</label>
                    <input type="text" inputMode="numeric" value={form.worker_count || ''}
                      onChange={(e) => setForm({...form, worker_count: Number(e.target.value.replace(/\D/g,''))})}
                      placeholder="0"
                      className="w-full border border-blue-200 bg-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"/>
                  </div>
                  <div>
                    <label className="text-xs text-gray-600 mb-1 block">ราคา/คน (บาท)</label>
                    <input type="text" inputMode="numeric" value={form.price_per_worker || ''}
                      onChange={(e) => setForm({...form, price_per_worker: Number(e.target.value.replace(/\D/g,''))})}
                      placeholder="0"
                      className="w-full border border-blue-200 bg-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"/>
                  </div>
                </div>
                <div className="bg-white rounded-lg p-3 border border-blue-200 mb-3">
                  <label className="flex items-center gap-2 cursor-pointer mb-2">
                    <input type="checkbox" checked={form.use_vat}
                      onChange={(e) => setForm({...form, use_vat: e.target.checked})}
                      className="rounded border-gray-300"/>
                    <span className="text-xs font-medium text-gray-700">คิด VAT 7% (ยอดตรวจปกติ + ตรวจพิเศษ รวมกันก่อน — ไม่รวมค่าข้าว)</span>
                  </label>
                  {form.use_vat && (
                    <div className="flex gap-3 pl-6 mb-2">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input type="radio" checked={form.vat_mode === 'exclusive'}
                          onChange={() => setForm({...form, vat_mode: 'exclusive'})}
                          className="text-[#4338CA]"/>
                        <span className="text-xs text-gray-600">ราคา + VAT (บวกเพิ่ม)</span>
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input type="radio" checked={form.vat_mode === 'inclusive'}
                          onChange={() => setForm({...form, vat_mode: 'inclusive'})}
                          className="text-[#4338CA]"/>
                        <span className="text-xs text-gray-600">ราคารวม VAT แล้ว</span>
                      </label>
                    </div>
                  )}
                  <label className="flex items-center gap-2 cursor-pointer pt-2 border-t border-gray-100">
                    <input type="checkbox" checked={form.use_wht}
                      onChange={(e) => setForm({...form, use_wht: e.target.checked})}
                      className="rounded border-gray-300"/>
                    <span className="text-xs font-medium text-gray-700">หัก ณ ที่จ่าย 3% (คิดจากยอดตรวจปกติ+พิเศษ รวมกัน ก่อน VAT)</span>
                  </label>
                </div>
                <div className="space-y-1.5 bg-white rounded-lg p-3 border border-blue-200">
                  <div className="flex justify-between text-xs text-gray-500">
                    <span>ยอดตรวจสุขภาพปกติ</span>
                    <span className="font-medium text-gray-700">฿{normalTotal.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}</span>
                  </div>
                  {specialAmountSelected > 0 && (
                    <div className="flex justify-between text-xs text-purple-600">
                      <span className="flex items-center gap-1"><IconMicroscope size={10}/>ยอดตรวจพิเศษ ({getSpecialWorkers(selected)} คน)</span>
                      <span className="font-medium">฿{specialAmountSelected.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-xs text-gray-600 border-t border-gray-100 pt-1">
                    <span>รวมฐานภาษี (ปกติ+พิเศษ) {form.use_vat && form.vat_mode === 'inclusive' ? '(ก่อน VAT)' : ''}</span>
                    <span className="font-medium">฿{vatBase.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}</span>
                  </div>
                  {form.use_vat && (
                    <div className="flex justify-between text-xs text-sky-600">
                      <span>VAT 7%</span>
                      <span className="font-medium">฿{vatAmount.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}</span>
                    </div>
                  )}
                  {mealAmountSelected > 0 && (
                    <div className="flex justify-between text-xs text-sky-600">
                      <span>✈️ ค่าข้าวไฟล์ทบิน ({selected.meal_price}×{selected.meal_count}กล่อง) — ไม่รวม VAT</span>
                      <span className="font-medium">฿{mealAmountSelected.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}</span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-gray-100 pt-1.5">
                    <span className="text-sm font-semibold text-gray-700">ยอดรวมทั้งหมด</span>
                    <span className="text-lg font-bold text-[#4338CA]">฿{grandTotalSelected.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}</span>
                  </div>
                  {creditUsed > 0 && (
                    <div className="flex justify-between text-xs text-emerald-600">
                      <span>หักเครดิตสะสม</span>
                      <span className="font-medium">- ฿{creditUsed.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}</span>
                    </div>
                  )}
                  {whtAmount > 0 && (
                    <div className="flex justify-between text-xs text-rose-600">
                      <span>หัก ณ ที่จ่าย 3% (จาก ฿{vatBase.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})})</span>
                      <span className="font-medium">- ฿{whtAmount.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}</span>
                    </div>
                  )}
                  {(creditUsed > 0 || whtAmount > 0) && (
                    <div className="flex justify-between border-t border-gray-100 pt-1.5">
                      <span className="text-sm font-semibold text-gray-700">ยอดที่ต้องชำระจริง</span>
                      <span className="text-lg font-bold text-emerald-600">฿{netDue.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}</span>
                    </div>
                  )}
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-gray-600 mb-1.5 block">ยอดรับชำระจริง (บาท)</label>
                <div className="flex gap-2">
                  <input type="text" inputMode="decimal"
                    value={form.amountTouched ? amountReceivedText : ''}
                    onChange={(e) => {
                      // อนุญาตเฉพาะตัวเลขกับจุดทศนิยม และให้มีจุดได้แค่จุดเดียว
                      let v = e.target.value.replace(/[^\d.]/g, '')
                      const firstDot = v.indexOf('.')
                      if (firstDot !== -1) {
                        v = v.slice(0, firstDot + 1) + v.slice(firstDot + 1).replace(/\./g, '')
                      }
                      setAmountReceivedText(v)
                      const num = v === '' || v === '.' ? 0 : Number(v)
                      setForm({...form, amount_received: isNaN(num) ? 0 : num, amountTouched: true})
                    }}
                    placeholder={`${netDue.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})} (ปล่อยว่าง = เท่ากับยอดที่ต้องชำระ)`}
                    className="flex-1 border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]"/>
                  <button type="button" onClick={() => { setAmountReceivedText('0'); setForm({...form, amount_received: 0, amountTouched: true}) }}
                    className="px-3 py-2.5 text-xs border border-red-200 text-red-500 rounded-lg hover:bg-red-50 whitespace-nowrap">
                    ยังไม่จ่าย (0)
                  </button>
                </div>
                {form.amountTouched && form.amount_received === 0 && (
                  <p className="text-xs text-amber-600 mt-1">⚠️ บันทึกเป็นยังไม่ได้รับชำระเลย (0 บาท) — ยอดนี้จะค้างเป็นหนี้เต็มจำนวน</p>
                )}
              </div>
              {excess > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3">
                  <p className="text-xs font-semibold text-amber-700">
                    ตรวจพบว่ารับชำระเกินยอดที่ต้องจ่าย ฿{excess.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                  </p>
                  <label className="flex items-center gap-2 cursor-pointer mt-2">
                    <input type="checkbox" checked={form.keep_excess_credit}
                      onChange={(e) => setForm({...form, keep_excess_credit: e.target.checked})}
                      className="rounded border-gray-300"/>
                    <span className="text-xs text-gray-700">เก็บส่วนเกินนี้ไว้เป็นเครดิตให้ลูกค้า (นำไปหักยอดจองครั้งหน้าได้)</span>
                  </label>
                  {form.keep_excess_credit && (
                    <div className="mt-2 pl-6">
                      <label className="text-xs text-gray-600 mb-1 block">จำนวนที่เก็บเป็นเครดิต (บาท)</label>
                      <input type="text" inputMode="decimal" value={form.credit_deposit_text}
                        onChange={(e) => setForm({...form, credit_deposit_text: parseDecimalText(e.target.value)})}
                        placeholder={`${excess.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})} (ปล่อยว่าง = เก็บทั้งหมด)`}
                        className="w-full border border-amber-300 bg-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"/>
                      <p className="text-xs text-gray-400 mt-1">เก็บได้สูงสุด ฿{excess.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}</p>
                    </div>
                  )}
                  {!form.keep_excess_credit && (
                    <p className="text-xs text-gray-400 mt-1">ถ้าไม่ติ๊ก ระบบจะไม่บันทึกส่วนเกินนี้เป็นเครดิต{prevCreditDeposited > 0 ? ` (จะยกเลิกเครดิต ฿${prevCreditDeposited.toLocaleString()} ที่เคยเก็บไว้)` : ''}</p>
                  )}
                </div>
              )}
              {prevCreditDeposited > 0 && excess === 0 && (
                <p className="text-xs text-sky-600 bg-sky-50 border border-sky-100 rounded-lg p-2">ยอดรับชำระไม่เกินแล้ว — บันทึกแล้วจะยกเลิกเครดิต ฿{prevCreditDeposited.toLocaleString()} ที่เคยเก็บไว้จากจองนี้</p>
              )}
              {creditWouldGoNegative && (
                <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2">⚠️ ลดเครดิตไม่ได้: เครดิตที่เก็บจากจองนี้ถูกนำไปหักกับจองอื่นแล้ว (คงเหลือ ฿{creditAvailableRaw.toLocaleString()}) — ให้ยกเลิก &quot;ใช้เครดิต&quot; ที่จองนั้นก่อน</p>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-gray-600 mb-1.5 block">วิธีชำระ</label>
                  <select value={form.method}
                    onChange={(e) => setForm({...form, method: e.target.value, bank_account_id: e.target.value === 'transfer' ? form.bank_account_id : ''})}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]">
                    <option value="transfer">โอนเงิน</option>
                    <option value="cash">เงินสด</option>
                    <option value="credit">เครดิต</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-gray-600 mb-1.5 block">สถานะ</label>
                  <select value={form.payment_status} onChange={(e) => setForm({...form, payment_status: e.target.value})}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]">
                    <option>ชำระเงินแล้ว</option><option>ยังไม่ชำระ</option>
                    <option>ค้างชำระ</option><option>เครดิต</option>
                  </select>
                </div>
              </div>
              {form.method === 'transfer' && (
                <div>
                  <label className="text-xs font-medium text-gray-600 mb-1.5 block">บัญชีที่รับโอน</label>
                  <select value={form.bank_account_id} onChange={(e) => setForm({...form, bank_account_id: e.target.value})}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]">
                    <option value="">เลือกบัญชี...</option>
                    {bankAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>{getBankAccountLabel(acc)} ({acc.account_number})</option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="text-xs font-medium text-gray-600 mb-1.5 block">เลขที่ใบวางบิล</label>
                <input value={form.invoice_no} onChange={(e) => setForm({...form, invoice_no: e.target.value})}
                  placeholder="INV-XXXX"
                  className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]"/>
              </div>
              <div>
                <label className="text-xs font-medium text-gray-600 mb-1.5 block">เลขที่อ้างอิง</label>
                <input value={form.ref_no} onChange={(e) => setForm({...form, ref_no: e.target.value})}
                  placeholder="เลขที่อ้างอิงการโอน..."
                  className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]"/>
              </div>
              <div>
                <label className="text-xs font-medium text-gray-600 mb-1.5 block">หมายเหตุ</label>
                <textarea value={form.note} onChange={(e) => setForm({...form, note: e.target.value})} rows={2}
                  placeholder="หมายเหตุเพิ่มเติม..."
                  className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]"/>
              </div>
              <button onClick={handleSave} disabled={savingPayment} className="w-full bg-[#4338CA] text-white rounded-lg py-2.5 text-sm font-semibold hover:bg-[#312E81] disabled:opacity-50 disabled:cursor-not-allowed transition-colors">
                {savingPayment ? 'กำลังบันทึก...' : 'บันทึกการชำระเงิน'}
              </button>
              <div className="border-t border-gray-100 pt-4">
                <p className="text-xs font-medium text-gray-600 mb-2">แนบสลิป ({slips.length} ไฟล์)</p>
                {slips.length > 0 && (
                  <div className="space-y-1.5 mb-2">
                    {slips.map((slip) => (
                      <div key={slip.id} className="flex items-center justify-between gap-2 p-2 bg-green-50 rounded-lg">
                        <div className="flex items-center gap-2 min-w-0">
                          <IconCheck size={13} className="text-green-600 flex-shrink-0"/>
                          <a href={slip.storage_url} target="_blank" className="text-xs text-green-700 hover:underline truncate">{slip.file_name}</a>
                        </div>
                        <button onClick={() => handleDeleteSlip(slip.id)} className="text-gray-400 hover:text-red-500 flex-shrink-0">
                          <IconX size={14}/>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <label className="flex items-center gap-2 px-4 py-2.5 border border-dashed border-gray-300 rounded-lg cursor-pointer hover:bg-gray-50 text-sm text-gray-500 transition-colors">
                  <IconUpload size={15}/>
                  {uploading ? 'กำลังอัพโหลด...' : 'แนบไฟล์สลิป (เลือกได้หลายไฟล์)'}
                  <input type="file" accept=".pdf,.jpg,.jpeg,.png" multiple onChange={handleUploadSlip} className="hidden" disabled={uploading}/>
                </label>
              </div>
              <div className="border-t border-gray-100 pt-4">
                <div className="flex justify-between items-center mb-2">
                  <p className="text-xs font-medium text-gray-600">ใบเสร็จรับเงิน ({receiptsForBooking.length} ใบ)</p>
                  <button
                    onClick={() => setReceiptModal({ mode: 'create' })}
                    disabled={!getP(selected)?.id}
                    title={!getP(selected)?.id ? 'กรุณาบันทึกการชำระเงินก่อน' : ''}
                    className="flex items-center gap-1 text-xs bg-[#4338CA] text-white px-3 py-1.5 rounded-lg hover:bg-[#312E81] disabled:opacity-40 disabled:cursor-not-allowed">
                    <IconReceipt size={13}/> ออกใบเสร็จ
                  </button>
                </div>
                {receiptsForBooking.length > 0 && (
                  <div className="space-y-1.5">
                    {receiptsForBooking.map((rc) => (
                      <div key={rc.id} className={`flex items-center justify-between gap-2 p-2 rounded-lg ${rc.is_cancelled ? 'bg-red-50' : 'bg-blue-50'}`}>
                        <div className="min-w-0">
                          <p className={`text-xs font-medium truncate ${rc.is_cancelled ? 'text-red-500 line-through' : 'text-blue-700'}`}>{rc.receipt_no}</p>
                          <p className="text-xs text-gray-400">{rc.issue_date} · ฿{rc.total_amount?.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})}</p>
                        </div>
                        <button onClick={() => setReceiptModal({ mode: 'view', receipt: rc })} className="text-xs text-[#4338CA] hover:underline flex-shrink-0">
                          {rc.is_cancelled ? 'ดู' : 'พิมพ์ซ้ำ'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="p-4 border-t border-gray-100 flex justify-end">
              <button onClick={() => setShowModal(false)} className="px-5 py-2 text-sm text-gray-500 hover:bg-gray-50 rounded-lg">ปิด</button>
            </div>
          </div>
        </div>
      )}

      {showSplitModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl w-full max-w-3xl shadow-2xl max-h-[90vh] flex flex-col">
            <div className="p-6 border-b border-gray-100 flex justify-between items-center">
              <div>
                <p className="text-base font-semibold text-gray-800">ตัดชำระหลายจอง</p>
                <p className="text-xs text-gray-400 mt-0.5">ใช้เมื่อลูกค้าโอนมาสลิปเดียว แต่มีหลายรายการจอง</p>
              </div>
              <button onClick={() => setShowSplitModal(false)} className="text-gray-400 hover:text-gray-600"><IconX size={20}/></button>
            </div>

            <div className="p-4 border-b border-gray-100 grid grid-cols-4 gap-3">
              <div className="col-span-2">
                <label className="text-xs text-gray-500 mb-1 block">ค้นหาลูกค้า หรือเลขจอง</label>
                <div className="relative">
                  <IconSearch size={14} className="absolute left-3 top-2.5 text-gray-400"/>
                  <input type="text" value={splitSearch} onChange={(e) => setSplitSearch(e.target.value)}
                    placeholder="พิมพ์ชื่อลูกค้า..."
                    className="w-full pl-8 pr-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]"/>
                </div>
              </div>
              <div>
                <label className="text-xs text-gray-500 mb-1 block">วันที่เริ่ม</label>
                <input type="date" value={splitDateFrom} onChange={(e) => setSplitDateFrom(e.target.value)}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]"/>
              </div>
              <div>
                <label className="text-xs text-gray-500 mb-1 block">วันที่สิ้นสุด</label>
                <input type="date" value={splitDateTo} onChange={(e) => setSplitDateTo(e.target.value)}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]"/>
              </div>
            </div>

            <div className="p-4 border-b border-gray-100 grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-gray-500 mb-1 block">ยอดที่ลูกค้าโอนมาจริง (บาท) — ยอดสลิปเดียว</label>
                <div className="flex gap-2">
                  <input type="text" inputMode="decimal" value={splitTotalReceivedText}
                    onChange={(e) => {
                      let v = e.target.value.replace(/[^\d.]/g, '')
                      const firstDot = v.indexOf('.')
                      if (firstDot !== -1) {
                        v = v.slice(0, firstDot + 1) + v.slice(firstDot + 1).replace(/\./g, '')
                      }
                      setSplitTotalReceivedText(v)
                      setSplitTotalReceived(v === '' || v === '.' ? '' : Number(v))
                    }}
                    placeholder="0"
                    className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]"/>
                  <button type="button" onClick={autoDistributeSplit}
                    className="px-3 py-2 text-xs bg-[#4338CA] text-white rounded-lg hover:bg-[#312E81] whitespace-nowrap">
                    แบ่งอัตโนมัติ
                  </button>
                </div>
                <p className="text-xs text-gray-400 mt-1">ติ๊กเลือกรายการที่ต้องการก่อน แล้วกด "แบ่งอัตโนมัติ" ระบบจะตัดยอดให้ตามลำดับจนกว่ายอดจะหมด</p>
              </div>
              <div>
                <label className="text-xs text-gray-500 mb-1 block">วิธีชำระ</label>
                <select value={splitSource.method}
                  onChange={(e) => setSplitSource({...splitSource, method: e.target.value, bank_account_id: e.target.value === 'transfer' ? splitSource.bank_account_id : ''})}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]">
                  <option value="transfer">โอนเงิน</option>
                  <option value="cash">เงินสด</option>
                  <option value="credit">เครดิต</option>
                </select>
              </div>
              {splitSource.method === 'transfer' && (
                <div>
                  <label className="text-xs text-gray-500 mb-1 block">บัญชีที่รับโอน</label>
                  <select value={splitSource.bank_account_id} onChange={(e) => setSplitSource({...splitSource, bank_account_id: e.target.value})}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]">
                    <option value="">เลือกบัญชี...</option>
                    {bankAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>{getBankAccountLabel(acc)} ({acc.account_number})</option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="text-xs text-gray-500 mb-1 block">แนบสลิป (ไฟล์เดียว ใช้กับทุกรายการที่เลือก)</label>
                <label className="flex items-center gap-2 px-3 py-2 border border-dashed border-gray-300 rounded-lg cursor-pointer hover:bg-gray-50 text-sm text-gray-500 transition-colors">
                  <IconUpload size={14}/>
                  <span className="truncate">{splitSlipFile ? splitSlipFile.name : 'เลือกไฟล์สลิป...'}</span>
                  <input type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => setSplitSlipFile(e.target.files?.[0] || null)} className="hidden"/>
                </label>
              </div>
            </div>

            <div className="px-4 pt-3 pb-1 grid grid-cols-3 gap-2">
              <div className="bg-blue-50 rounded-xl px-4 py-2 text-center">
                <p className="text-xs text-blue-500">ยอดที่โอนมา</p>
                <p className="text-lg font-bold text-[#4338CA]">฿{(Number(splitTotalReceived) || 0).toLocaleString()}</p>
              </div>
              <div className="bg-emerald-50 rounded-xl px-4 py-2 text-center">
                <p className="text-xs text-emerald-500">ยอดที่ตัดแล้ว</p>
                <p className="text-lg font-bold text-emerald-600">฿{splitTotal.toLocaleString()}</p>
              </div>
              <div className={`rounded-xl px-4 py-2 text-center ${splitUnallocated === 0 ? 'bg-gray-50' : 'bg-amber-50'}`}>
                <p className={`text-xs ${splitUnallocated === 0 ? 'text-gray-400' : 'text-amber-600'}`}>ยังไม่ได้จัดสรร</p>
                <p className={`text-lg font-bold ${splitUnallocated === 0 ? 'text-gray-400' : 'text-amber-600'}`}>฿{splitUnallocated.toLocaleString()}</p>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {splitLoading ? (
                <p className="text-sm text-gray-400 text-center py-8">กำลังโหลดรายการ...</p>
              ) : (
                <>
                  <div className="grid grid-cols-6 gap-2 px-3 py-2 bg-gray-50 rounded-lg text-xs font-semibold text-gray-500 mb-2">
                    <span className="col-span-2">ลูกค้า / เลขจอง</span>
                    <span>วันที่</span>
                    <span>ยอดรวม</span>
                    <span className="col-span-2">ยอดที่ตัด (บาท)</span>
                  </div>
                  {filteredSplitPayments.length === 0 ? (
                    <p className="text-sm text-gray-400 text-center py-8">ไม่พบรายการที่ค้นหา</p>
                  ) : filteredSplitPayments.map((sp) => (
                    <div key={sp.booking_id} className={`grid grid-cols-6 gap-2 px-3 py-2.5 rounded-lg mb-1.5 items-center border transition-colors ${sp.selected ? 'border-blue-200 bg-blue-50' : 'border-gray-100 bg-white'}`}>
                      <div className="col-span-2 flex items-center gap-2">
                        <input type="checkbox" checked={sp.selected}
                          onChange={(e) => updateSplitItem(sp.booking_id, { selected: e.target.checked, amount: e.target.checked ? sp.amount : 0 })}
                          className="rounded border-gray-300"/>
                        <div>
                          <p className="text-xs font-medium text-gray-800">{sp.customer_name}</p>
                          <p className="text-xs text-gray-400 font-mono">{sp.case_number}</p>
                        </div>
                      </div>
                      <span className="text-xs text-gray-500">{sp.booking_date}</span>
                      <span className="text-xs font-medium text-gray-700">{sp.grand_total > 0 ? `฿${sp.grand_total.toLocaleString()}` : '-'}</span>
                      <div className="col-span-2">
                        <input type="text" inputMode="numeric"
                          value={sp.amount || ''}
                          disabled={!sp.selected}
                          onChange={(e) => updateSplitItem(sp.booking_id, { amount: Number(e.target.value.replace(/\D/g,'')) })}
                          placeholder="0"
                          className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA] disabled:bg-gray-50 disabled:text-gray-300"/>
                      </div>
                    </div>
                  ))}
                </>
              )}
            </div>
            <div className="p-4 border-t border-gray-100 flex gap-2 justify-end">
              <button onClick={() => setShowSplitModal(false)} className="px-5 py-2 text-sm text-gray-500 hover:bg-gray-50 rounded-lg">ยกเลิก</button>
              <button onClick={handleSplitSave}
                disabled={splitSaving || splitPayments.filter(s => s.selected && s.amount > 0).length === 0}
                className="px-5 py-2 text-sm bg-[#4338CA] text-white rounded-lg hover:bg-[#312E81] disabled:opacity-50 font-medium transition-colors">
                {splitSaving ? 'กำลังบันทึก...' : `บันทึก (${splitPayments.filter(s => s.selected).length} รายการ)`}
              </button>
            </div>
          </div>
        </div>
      )}
      {showCompanySettings && (
        <CompanySettingsModal
          settings={companySettings}
          onClose={() => setShowCompanySettings(false)}
          onSaved={(s) => setCompanySettings(s)}
        />
      )}

      {receiptModal && (
        <ReceiptModal
          mode={receiptModal.mode}
          booking={selected}
          payment={getP(selected)}
          companySettings={companySettings}
          existingReceipt={receiptModal.receipt}
          onClose={() => setReceiptModal(null)}
          onIssued={() => { if (selected?.id) fetchReceiptsForBooking(selected.id) }}
          onCancelled={() => { if (selected?.id) fetchReceiptsForBooking(selected.id) }}
        />
      )}
    </div>
  )
}