/** Read a text field from a form post; multipart `File` values or a missing field are ''. */
export function textField(formData: FormData, name: string): string {
	const value = formData.get(name);
	return typeof value === 'string' ? value : '';
}
